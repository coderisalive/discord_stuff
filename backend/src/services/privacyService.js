const { ForbiddenError, NotFoundError, ValidationError } = require('../domain/errors');
const { normalizeChatId } = require('../domain/chatId');

const createPrivacyService = ({
  userRepository,
  blockedUserRepository,
  messageRequestRepository,
  chatIdService,
}) => {
  const resolveTargetUser = async ({ targetUid, targetChatId }) => {
    if (targetUid) {
      const user = await userRepository.findByUid(targetUid);
      if (user) return user;
    }
    if (targetChatId) {
      const user = await userRepository.findByChatId(normalizeChatId(targetChatId));
      if (user) return user;
    }
    return null;
  };

  const hasMutualContact = async (uidA, uidB) => {
    if (!userRepository?.listContacts) return false;
    const contacts = await userRepository.listContacts(uidA);
    return contacts.some((c) => c.uid === uidB || c.firebaseUID === uidB);
  };

  return {
    getPrivacySettings: async (uid) => {
      const user = await userRepository.findByUid(uid);
      if (!user) throw new NotFoundError('User not found');

      const blocked = blockedUserRepository
        ? await blockedUserRepository.listBlockedByUser(uid)
        : [];

      return {
        accountVisibility: user.accountVisibility === 'private' ? 'private' : 'public',
        emailDiscoverable: Boolean(user.emailDiscoverable),
        phoneDiscoverable: Boolean(user.phoneDiscoverable),
        chatId: user.chatId || '',
        chatIdChanged: Boolean(user.chatIdChanged),
        chatIdChangedAt: user.chatIdChangedAt || null,
        blockedCount: blocked.length,
      };
    },

    updatePrivacySettings: async (uid, { accountVisibility, emailDiscoverable, phoneDiscoverable }) => {
      const existing = await userRepository.findByUid(uid);
      if (!existing) throw new NotFoundError('User not found');

      const nextVisibility =
        accountVisibility !== undefined
          ? accountVisibility
          : existing.accountVisibility === 'private'
            ? 'private'
            : 'public';

      const nextEmailDisc =
        emailDiscoverable !== undefined ? emailDiscoverable : Boolean(existing.emailDiscoverable);
      const nextPhoneDisc =
        phoneDiscoverable !== undefined ? phoneDiscoverable : Boolean(existing.phoneDiscoverable);

      const updates = {
        accountVisibility: nextVisibility,
        emailDiscoverable: nextEmailDisc,
        phoneDiscoverable: nextPhoneDisc,
        updatedAt: new Date().toISOString(),
      };

      await userRepository.update(uid, updates);
      const merged = { ...existing, ...updates };
      if (userRepository.upsertSearchIndex && chatIdService?.buildSearchIndex) {
        await userRepository.upsertSearchIndex(uid, chatIdService.buildSearchIndex(merged));
      }

      return {
        accountVisibility: merged.accountVisibility,
        emailDiscoverable: merged.emailDiscoverable,
        phoneDiscoverable: merged.phoneDiscoverable,
        chatId: merged.chatId || '',
        chatIdChanged: Boolean(merged.chatIdChanged),
        chatIdChangedAt: merged.chatIdChangedAt || null,
      };
    },

    blockUser: async (uid, { targetUid, targetChatId }) => {
      const target = await resolveTargetUser({ targetUid, targetChatId });
      if (!target) throw new NotFoundError('User not found');
      const resolvedUid = target.uid || target.firebaseUID;
      if (resolvedUid === uid) throw new ValidationError('Cannot block yourself');

      const record = await blockedUserRepository.block({
        blockerUid: uid,
        blockedUid: resolvedUid,
        blockedSnapshot: {
          name: target.fullName || target.name || 'User',
          chatId: target.chatId || null,
          avatar: target.profilePicture || target.avatar || '',
        },
      });

      if (messageRequestRepository) {
        const pairId = messageRequestRepository.buildPairId(uid, resolvedUid);
        const existingReq = await messageRequestRepository.findByPairId(pairId);
        if (existingReq && existingReq.status !== 'blocked') {
          await messageRequestRepository.update(pairId, {
            status: 'blocked',
            blockedBy: uid,
            updatedAt: Date.now(),
          });
        }
      }

      return record;
    },

    unblockUser: async (uid, { targetUid, targetChatId }) => {
      let resolvedUid = targetUid;
      if (!resolvedUid && targetChatId) {
        const target = await userRepository.findByChatId(normalizeChatId(targetChatId));
        resolvedUid = target?.uid || target?.firebaseUID;
      }
      if (!resolvedUid) throw new NotFoundError('Blocked user not found');

      await blockedUserRepository.unblock({ blockerUid: uid, blockedUid: resolvedUid });
      return { unblockedUid: resolvedUid };
    },

    listBlockedUsers: async (uid) => {
      if (!blockedUserRepository) return [];
      const rows = await blockedUserRepository.listBlockedByUser(uid);
      return rows.map((row) => ({
        blockedUid: row.blockedUid,
        blockedName: row.blockedName,
        blockedChatId: row.blockedChatId,
        blockedAvatar: row.blockedAvatar,
        createdAt: row.createdAt,
      }));
    },

    canUsersInteract: async (senderUid, targetUid, { targetUser = null } = {}) => {
      if (blockedUserRepository) {
        const blockState = await blockedUserRepository.isBlockedBetween(senderUid, targetUid);
        if (blockState.blocked) {
          throw new ForbiddenError('Messaging is unavailable between these accounts');
        }
      }

      const recipient = targetUser || (await userRepository.findByUid(targetUid));
      if (!recipient) throw new NotFoundError('Recipient user not found');

      // Backward compatibility: accounts without accountVisibility field behave as public
      if (recipient.accountVisibility !== 'private') {
        return { allowed: true, reason: 'public_account' };
      }

      if (messageRequestRepository) {
        const reqRecord = await messageRequestRepository.findByUsers(senderUid, targetUid);
        if (reqRecord?.status === 'accepted') {
          return { allowed: true, reason: 'request_accepted' };
        }
      }

      if (await hasMutualContact(targetUid, senderUid)) {
        return { allowed: true, reason: 'existing_contact' };
      }

      throw new ForbiddenError(
        'This account is private. Send a message request before starting a chat.',
      );
    },
  };
};

module.exports = { createPrivacyService };
