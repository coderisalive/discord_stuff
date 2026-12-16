const {
  normalizeChatId,
  normalizeEmail,
  normalizePhone,
  normalizeIndianMobile,
  normalizeFullName,
  isValidEmail,
  isValidPhone,
  isValidLookupChatId,
  hashLookupIdentifier,
} = require('../domain/chatId');

/**
 * Formats discovery output while strictly redacting email, phone, UID, and internal secrets.
 */
const redactSearchCandidate = (candidate, { relationshipStatus = 'none', mutualFriendsCount = 0 } = {}) => {
  const visibility = candidate.accountVisibility === 'private' ? 'private' : 'public';
  const name = candidate.fullName || candidate.name || 'User';
  const avatar = candidate.profilePicture || candidate.avatar || '';

  return {
    name,
    fullName: name,
    chatId: candidate.chatId,
    avatar,
    profilePicture: avatar,
    accountVisibility: visibility,
    publicKey: candidate.publicKey || null,
    mutualFriendsCount,
    relationshipStatus,
    canDirectMessage: visibility === 'public' || relationshipStatus === 'connected' || relationshipStatus === 'accepted',
    canSendRequest: visibility === 'private' && relationshipStatus !== 'connected' && relationshipStatus !== 'accepted' && relationshipStatus !== 'pending_outgoing',
  };
};

const createDiscoveryService = ({
  userRepository,
  blockedUserRepository,
  messageRequestRepository,
  lookupSecret,
}) => {
  const getRelationshipInfo = async (requesterUid, requesterContactSet, targetUid) => {
    if (requesterContactSet.has(targetUid)) {
      return { relationshipStatus: 'connected' };
    }
    if (!messageRequestRepository) {
      return { relationshipStatus: 'none' };
    }
    const req = await messageRequestRepository.findByUsers(requesterUid, targetUid);
    if (!req) return { relationshipStatus: 'none' };
    if (req.status === 'accepted') return { relationshipStatus: 'accepted' };
    if (req.status === 'pending') {
      return {
        relationshipStatus: req.senderUid === requesterUid ? 'pending_outgoing' : 'pending_incoming',
      };
    }
    if (req.status === 'declined') return { relationshipStatus: 'declined' };
    return { relationshipStatus: 'none' };
  };

  const countMutualFriends = async (requesterContactSet, targetUid) => {
    if (requesterContactSet.size === 0 || !userRepository.listContacts) return 0;
    const targetContacts = await userRepository.listContacts(targetUid);
    let count = 0;
    for (const c of targetContacts) {
      if (requesterContactSet.has(c.uid || c.firebaseUID)) count += 1;
    }
    return count;
  };

  const evaluateCandidate = async (requesterUid, requesterContactSet, candidate, searchMethod, { exactName } = {}) => {
    const candidateUid = candidate.uid || candidate.firebaseUID;
    if (!candidateUid || candidateUid === requesterUid) return null;

    if (blockedUserRepository) {
      const blocked = await blockedUserRepository.isBlockedBetween(requesterUid, candidateUid);
      if (blocked.blocked) return null;
    }

    const visibility = candidate.accountVisibility === 'private' ? 'private' : 'public';

    // Strict server-side authorization matrix regardless of index data
    if (visibility === 'private') {
      if (searchMethod === 'chatId') {
        // Allowed: exact normalized ChatID match
      } else if (searchMethod === 'nameChatId') {
        const candidateNormName = normalizeFullName(candidate.fullName || candidate.name || '');
        if (!exactName || candidateNormName !== exactName) return null;
      } else {
        // Name-only, email, and phone searches MUST never reveal private accounts
        return null;
      }
    } else {
      if (searchMethod === 'email' && !candidate.emailDiscoverable) return null;
      if (searchMethod === 'phone' && !candidate.phoneDiscoverable) return null;
    }

    const rel = await getRelationshipInfo(requesterUid, requesterContactSet, candidateUid);
    const mutualFriendsCount = await countMutualFriends(requesterContactSet, candidateUid);
    return redactSearchCandidate(candidate, {
      relationshipStatus: rel.relationshipStatus,
      mutualFriendsCount,
    });
  };

  return {
    searchUsers: async (requesterUid, params = {}) => {
      const rawQuery = (params.q || params.query || '').trim();
      const mode = params.mode || 'auto';
      const limit = Math.min(Math.max(Number(params.limit) || 15, 1), 20);
      const offset = Math.max(Number(params.cursor) || 0, 0);

      const requesterContacts = userRepository.listContacts
        ? await userRepository.listContacts(requesterUid)
        : [];
      const requesterContactSet = new Set(requesterContacts.map((c) => c.uid || c.firebaseUID));

      // 1. Explicit Name + ChatID combination (permitted for Private & Public)
      if (mode === 'nameChatId' || (params.name && params.chatId)) {
        const targetChatId = normalizeChatId(params.chatId || rawQuery.split(/\s+/).pop());
        const targetNameRaw = params.name || rawQuery.split(/\s+/).slice(0, -1).join(' ');
        const targetNormName = normalizeFullName(targetNameRaw);
        if (!targetChatId || !targetNormName) {
          return { results: [], nextCursor: null };
        }

        const candidate =
          (userRepository.findSearchIndexByChatId &&
            (await userRepository.findSearchIndexByChatId(targetChatId))) ||
          (await userRepository.findByChatId(targetChatId));
        if (!candidate) return { results: [], nextCursor: null };

        const result = await evaluateCandidate(requesterUid, requesterContactSet, candidate, 'nameChatId', {
          exactName: targetNormName,
        });
        return { results: result ? [result] : [], nextCursor: null };
      }

      // Check inline "Full Name chat_id" pattern in unified search bar (e.g. "Alex Rivera alex_73182")
      const parts = rawQuery.split(/\s+/).filter(Boolean);
      if (mode === 'auto' && parts.length >= 2) {
        const lastToken = normalizeChatId(parts[parts.length - 1]);
        if (isValidLookupChatId(lastToken)) {
          const maybeCandidate =
            (userRepository.findSearchIndexByChatId &&
              (await userRepository.findSearchIndexByChatId(lastToken))) ||
            (await userRepository.findByChatId(lastToken));
          if (maybeCandidate) {
            const namePortion = normalizeFullName(parts.slice(0, -1).join(' '));
            const matched = await evaluateCandidate(
              requesterUid,
              requesterContactSet,
              maybeCandidate,
              'nameChatId',
              { exactName: namePortion },
            );
            return { results: matched ? [matched] : [], nextCursor: null };
          }
        }
      }

      // 2. Email lookup (Public accounts with emailDiscoverable === true only)
      if (mode === 'email' || (mode === 'auto' && isValidEmail(rawQuery))) {
        const emailNorm = normalizeEmail(rawQuery);
        if (!isValidEmail(emailNorm)) return { results: [], nextCursor: null };

        const emailHash = hashLookupIdentifier(emailNorm, lookupSecret);
        let candidates = userRepository.searchPublicIndexesByEmailHash
          ? await userRepository.searchPublicIndexesByEmailHash(emailHash)
          : [];
        if (candidates.length === 0 && userRepository.findByEmail) {
          const u = await userRepository.findByEmail(emailNorm);
          if (u) candidates = [u];
        }

        const out = [];
        for (const c of candidates) {
          const safe = await evaluateCandidate(requesterUid, requesterContactSet, c, 'email');
          if (safe) out.push(safe);
        }
        return { results: out.slice(0, limit), nextCursor: null };
      }

      // 3. Phone lookup (Public accounts with phoneDiscoverable === true only)
      const indianPhone = normalizeIndianMobile(rawQuery);
      const isPhoneInput = indianPhone.valid || isValidPhone(rawQuery);
      if (mode === 'phone' || (mode === 'auto' && isPhoneInput)) {
        const phoneNorm = indianPhone.valid ? indianPhone.e164 : normalizePhone(rawQuery);
        if (!isValidPhone(phoneNorm)) return { results: [], nextCursor: null };

        const phoneHash = hashLookupIdentifier(phoneNorm, lookupSecret);
        let candidates = userRepository.searchPublicIndexesByPhoneHash
          ? await userRepository.searchPublicIndexesByPhoneHash(phoneHash)
          : [];
        if (candidates.length === 0 && userRepository.findByPhone) {
          const u =
            (await userRepository.findByPhone(phoneNorm)) ||
            (indianPhone.valid ? await userRepository.findByPhone(indianPhone.mobile10) : null);
          if (u) candidates = [u];
        }

        const out = [];
        for (const c of candidates) {
          const safe = await evaluateCandidate(requesterUid, requesterContactSet, c, 'phone');
          if (safe) out.push(safe);
        }
        return { results: out.slice(0, limit), nextCursor: null };
      }

      // 4. Exact ChatID lookup (Allowed for both Public and Private)
      // In 'auto' mode, if exact ChatID finds nobody, fall through to Public Name search!
      if (mode === 'chatId' || (mode === 'auto' && isValidLookupChatId(rawQuery))) {
        const chatIdNorm = normalizeChatId(rawQuery);
        const candidate =
          (userRepository.findSearchIndexByChatId &&
            (await userRepository.findSearchIndexByChatId(chatIdNorm))) ||
          (await userRepository.findByChatId(chatIdNorm));
        if (candidate) {
          const safe = await evaluateCandidate(requesterUid, requesterContactSet, candidate, 'chatId');
          if (safe || mode === 'chatId') {
            return { results: safe ? [safe] : [], nextCursor: null };
          }
        } else if (mode === 'chatId') {
          return { results: [], nextCursor: null };
        }
      }

      // 5. Public-only Name search (Never returns Private accounts)
      const nameToken = normalizeFullName(rawQuery).split(' ')[0]?.slice(0, 12);
      if (!nameToken || nameToken.length < 2) {
        return { results: [], nextCursor: null };
      }

      const fetchCount = offset + limit + 1;
      const rawMatches = userRepository.searchPublicIndexesByNameToken
        ? await userRepository.searchPublicIndexesByNameToken(nameToken, { limit: fetchCount })
        : [];

      const normFull = normalizeFullName(rawQuery);
      const filtered = [];
      for (const c of rawMatches) {
        const candidateName = normalizeFullName(c.fullName || c.name || '');
        if (!candidateName.includes(normFull)) continue;
        const safe = await evaluateCandidate(requesterUid, requesterContactSet, c, 'name');
        if (safe) filtered.push(safe);
      }

      const paged = filtered.slice(offset, offset + limit);
      const nextCursor = filtered.length > offset + limit ? offset + limit : null;
      return { results: paged, nextCursor };
    },
  };
};

module.exports = { createDiscoveryService, redactSearchCandidate };
