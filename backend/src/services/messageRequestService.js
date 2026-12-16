const {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  TooManyRequestsError,
  ValidationError,
} = require('../domain/errors');
const { buildDirectChatId, normalizeChatId } = require('../domain/chatId');

const REQUEST_COOLDOWN_MS = 60 * 1000;

const createMessageRequestService = ({
  userRepository,
  messageRequestRepository,
  blockedUserRepository,
  privacyService,
}) => {
  const resolveTarget = async ({ targetUid, recipientChatId, chatId }) => {
    const idQuery = recipientChatId || chatId;
    if (idQuery) {
      const user = await userRepository.findByChatId(normalizeChatId(idQuery));
      if (user) return user;
    }
    if (targetUid) {
      const user = await userRepository.findByUid(targetUid);
      if (user) return user;
    }
    return null;
  };

  return {
    /**
     * Initiates or opens an existing direct conversation with an authorized user (Public, or Private with accepted request).
     */
    startDirectConversation: async (requesterUid, { chatId, targetUid }) => {
      const target = await resolveTarget({ targetUid, chatId });
      if (!target) throw new NotFoundError('User not found');

      const resolvedTargetUid = target.uid || target.firebaseUID;
      if (resolvedTargetUid === requesterUid) {
        throw new ValidationError('Cannot start a conversation with yourself');
      }

      await privacyService.canUsersInteract(requesterUid, resolvedTargetUid, { targetUser: target });

      const requester = await userRepository.findByUid(requesterUid);
      const directChatId = buildDirectChatId(requesterUid, resolvedTargetUid);

      const targetContact = {
        uid: resolvedTargetUid,
        firebaseUID: resolvedTargetUid,
        name: target.fullName || target.name || 'User',
        chatId: target.chatId || null,
        avatar: target.profilePicture || target.avatar || '',
        publicKey: target.publicKey || null,
        addedAt: Date.now(),
      };

      const existingContacts = await userRepository.listContacts(requesterUid);
      const alreadyListed = existingContacts.some(
        (c) => (c.uid || c.firebaseUID) === resolvedTargetUid,
      );

      if (!alreadyListed) {
        await userRepository.upsertContact(requesterUid, resolvedTargetUid, {
          ...targetContact,
          lastMessage: 'Start chatting',
          lastMessageTime: Date.now(),
          unread: 0,
        });
      }

      return {
        chatId: directChatId,
        reused: alreadyListed,
        contact: targetContact,
        requesterName: requester?.fullName || requester?.name || 'User',
      };
    },

    sendRequest: async (senderUid, { recipientChatId, targetUid, introMessage }) => {
      const recipient = await resolveTarget({ targetUid, recipientChatId });
      if (!recipient) throw new NotFoundError('Recipient user not found');

      const recipientUid = recipient.uid || recipient.firebaseUID;
      if (recipientUid === senderUid) {
        throw new ValidationError('Cannot send a message request to yourself');
      }

      if (blockedUserRepository) {
        const blockState = await blockedUserRepository.isBlockedBetween(senderUid, recipientUid);
        if (blockState.blocked) {
          throw new ForbiddenError('Cannot send message request to this account');
        }
      }

      const sender = await userRepository.findByUid(senderUid);
      if (!sender) throw new NotFoundError('Sender profile not found');

      const pairId = messageRequestRepository.buildPairId(senderUid, recipientUid);
      const existing = await messageRequestRepository.findByPairId(pairId);

      if (existing) {
        if (existing.status === 'pending') {
          throw new ConflictError('A message request is already pending for this user');
        }
        if (existing.status === 'accepted') {
          throw new ConflictError('This user has already accepted your message request');
        }
        if (existing.status === 'blocked') {
          throw new ForbiddenError('Cannot send message request to this account');
        }
        if (
          existing.status === 'declined' &&
          existing.lastSentAt &&
          Date.now() - existing.lastSentAt < REQUEST_COOLDOWN_MS
        ) {
          throw new TooManyRequestsError('Please wait before sending another message request');
        }
      }

      const now = Date.now();
      const record = {
        id: pairId,
        senderUid,
        recipientUid,
        senderSnapshot: {
          name: sender.fullName || sender.name || 'User',
          chatId: sender.chatId || '',
          avatar: sender.profilePicture || sender.avatar || '',
        },
        recipientSnapshot: {
          name: recipient.fullName || recipient.name || 'User',
          chatId: recipient.chatId || '',
          avatar: recipient.profilePicture || recipient.avatar || '',
        },
        introMessage: introMessage.trim(),
        status: 'pending',
        requestCount: (existing?.requestCount || 0) + 1,
        lastSentAt: now,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
        respondedAt: null,
      };

      await messageRequestRepository.upsert(pairId, record);
      return record;
    },

    respondToRequest: async (requesterUid, requestId, action) => {
      const existing = await messageRequestRepository.findByPairId(requestId);
      if (!existing) throw new NotFoundError('Message request not found');

      if (existing.recipientUid !== requesterUid) {
        throw new ForbiddenError('Only the recipient can respond to this message request');
      }

      if (existing.status !== 'pending') {
        throw new ConflictError(`Request has already been ${existing.status}`);
      }

      if (blockedUserRepository) {
        const blockState = await blockedUserRepository.isBlockedBetween(
          existing.senderUid,
          existing.recipientUid,
        );
        if (blockState.blocked) {
          throw new ForbiddenError('Users are blocked');
        }
      }

      const now = Date.now();
      const nextStatus = action === 'accept' ? 'accepted' : 'declined';
      await messageRequestRepository.update(requestId, {
        status: nextStatus,
        respondedAt: now,
        updatedAt: now,
      });

      let establishedChatId = null;
      if (action === 'accept') {
        establishedChatId = buildDirectChatId(existing.senderUid, existing.recipientUid);
        const userMap = await userRepository.findByUids([existing.senderUid, existing.recipientUid]);
        const senderProfile = userMap.get(existing.senderUid) || {};
        const recipientProfile = userMap.get(existing.recipientUid) || {};

        await Promise.all([
          userRepository.upsertContact(existing.recipientUid, existing.senderUid, {
            uid: existing.senderUid,
            firebaseUID: existing.senderUid,
            name: senderProfile.fullName || senderProfile.name || existing.senderSnapshot?.name || 'User',
            chatId: senderProfile.chatId || existing.senderSnapshot?.chatId || '',
            avatar: senderProfile.profilePicture || senderProfile.avatar || existing.senderSnapshot?.avatar || '',
            publicKey: senderProfile.publicKey || null,
            lastMessage: existing.introMessage,
            lastMessageTime: now,
            unread: 0,
          }),
          userRepository.upsertContact(existing.senderUid, existing.recipientUid, {
            uid: existing.recipientUid,
            firebaseUID: existing.recipientUid,
            name:
              recipientProfile.fullName ||
              recipientProfile.name ||
              existing.recipientSnapshot?.name ||
              'User',
            chatId: recipientProfile.chatId || existing.recipientSnapshot?.chatId || '',
            avatar:
              recipientProfile.profilePicture ||
              recipientProfile.avatar ||
              existing.recipientSnapshot?.avatar ||
              '',
            publicKey: recipientProfile.publicKey || null,
            lastMessage: existing.introMessage,
            lastMessageTime: now,
            unread: 0,
          }),
        ]);
      }

      return {
        ...existing,
        status: nextStatus,
        respondedAt: now,
        updatedAt: now,
        chatId: establishedChatId,
      };
    },

    listRequests: async (uid, { direction = 'incoming', status = 'all', limit = 30 } = {}) => {
      const format = (row, role) => ({
        id: row.id,
        direction: role,
        status: row.status,
        introMessage: row.introMessage,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        respondedAt: row.respondedAt || null,
        peer: role === 'incoming' ? row.senderSnapshot : row.recipientSnapshot,
      });

      if (direction === 'incoming') {
        const rows = await messageRequestRepository.listIncoming(uid, { status, limit });
        return rows.map((r) => format(r, 'incoming'));
      }
      if (direction === 'outgoing') {
        const rows = await messageRequestRepository.listOutgoing(uid, { status, limit });
        return rows.map((r) => format(r, 'outgoing'));
      }

      const [incoming, outgoing] = await Promise.all([
        messageRequestRepository.listIncoming(uid, { status, limit }),
        messageRequestRepository.listOutgoing(uid, { status, limit }),
      ]);
      return [
        ...incoming.map((r) => format(r, 'incoming')),
        ...outgoing.map((r) => format(r, 'outgoing')),
      ].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    },
  };
};

module.exports = { createMessageRequestService };
