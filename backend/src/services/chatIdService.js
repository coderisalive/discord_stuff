const {
  normalizeChatId,
  normalizeEmail,
  normalizePhone,
  normalizeFullName,
  buildNameTokens,
  hashLookupIdentifier,
  validateCustomChatId,
  generateUniqueAutoChatId,
} = require('../domain/chatId');
const { ValidationError } = require('../domain/errors');

/**
 * Builds the privacy-aware discovery document stored in `userSearchIndexes/{uid}`.
 * Private accounts never store searchable name tokens, email hashes, or phone hashes.
 */
const buildUserSearchIndex = (user, lookupSecret) => {
  const uid = user.uid || user.firebaseUID;
  const fullName = user.fullName || user.name || 'User';
  const visibility = user.accountVisibility === 'private' ? 'private' : 'public';
  const isPublic = visibility === 'public';

  const normEmail = normalizeEmail(user.normalizedEmail || user.email || '');
  const normPhone = normalizePhone(user.normalizedPhone || user.mobileNumber || '');
  const chatId = user.chatId || '';
  const normChatId = normalizeChatId(user.normalizedChatId || chatId);

  return {
    uid,
    fullName,
    name: fullName,
    normalizedName: normalizeFullName(fullName),
    nameTokens: isPublic ? buildNameTokens(fullName) : [],
    chatId,
    normalizedChatId: normChatId,
    avatar: user.profilePicture || user.avatar || '',
    profilePicture: user.profilePicture || user.avatar || '',
    accountVisibility: visibility,
    emailDiscoverable: isPublic && Boolean(user.emailDiscoverable),
    phoneDiscoverable: isPublic && Boolean(user.phoneDiscoverable),
    emailHash:
      isPublic && user.emailDiscoverable && normEmail
        ? hashLookupIdentifier(normEmail, lookupSecret)
        : null,
    phoneHash:
      isPublic && user.phoneDiscoverable && normPhone
        ? hashLookupIdentifier(normPhone, lookupSecret)
        : null,
    publicKey: user.publicKey || null,
    updatedAt: Date.now(),
  };
};

const createChatIdService = ({ userRepository, lookupSecret }) => {
  const buildSuggestions = async (baseSlug) => {
    const clean = baseSlug.replace(/[^a-z0-9]/g, '').slice(0, 12) || 'user';
    const candidates = [
      `${clean}_${Math.floor(100 + Math.random() * 900)}`,
      `${clean}_${Math.floor(1000 + Math.random() * 9000)}`,
      `${clean}_ch`,
    ];
    const results = [];
    for (const cand of candidates) {
      const check = validateCustomChatId(cand);
      if (check.valid && !(await userRepository.isChatIdReservedOrHistorical(check.normalized))) {
        results.push(check.normalized);
      }
    }
    return results.slice(0, 3);
  };

  return {
    buildSearchIndex: (user) => buildUserSearchIndex(user, lookupSecret),

    generateInitialChatId: async (name, email) =>
      generateUniqueAutoChatId(
        (candidate) => userRepository.isChatIdReservedOrHistorical(normalizeChatId(candidate)),
        name,
        email,
      ),

    checkAvailability: async (requesterUid, rawChatId) => {
      const check = validateCustomChatId(rawChatId);
      if (!check.valid) {
        return {
          available: false,
          normalizedChatId: check.normalized,
          reason: check.reason,
          suggestions: [],
        };
      }

      const currentUser = requesterUid ? await userRepository.findByUid(requesterUid) : null;
      const currentNorm = normalizeChatId(currentUser?.normalizedChatId || currentUser?.chatId);
      if (currentNorm && currentNorm === check.normalized) {
        return {
          available: false,
          normalizedChatId: check.normalized,
          reason: 'This is already your current ChatID',
          suggestions: [],
        };
      }

      const taken = await userRepository.isChatIdReservedOrHistorical(check.normalized);
      if (taken) {
        return {
          available: false,
          normalizedChatId: check.normalized,
          reason: 'This ChatID is already taken',
          suggestions: await buildSuggestions(check.normalized),
        };
      }

      return {
        available: true,
        normalizedChatId: check.normalized,
        reason: null,
        suggestions: [],
      };
    },

    changeChatIdOneTime: async (uid, rawNewChatId) => {
      const check = validateCustomChatId(rawNewChatId);
      if (!check.valid) {
        throw new ValidationError(check.reason || 'Invalid ChatID format');
      }

      const updatedUser = await userRepository.changeChatIdAtomically({
        uid,
        newChatId: check.normalized,
        newNormalizedChatId: check.normalized,
        buildSearchIndex: (u) => buildUserSearchIndex(u, lookupSecret),
      });

      return {
        chatId: updatedUser.chatId,
        normalizedChatId: updatedUser.normalizedChatId,
        chatIdChanged: true,
        chatIdChangedAt: updatedUser.chatIdChangedAt,
      };
    },
  };
};

module.exports = { createChatIdService, buildUserSearchIndex };
