const { buildDirectChatId, isDirectChatParticipant } = require('../domain/chatId');
const { formatLastMessagePreview } = require('../domain/messagePreview');
const { ForbiddenError, NotFoundError, ValidationError } = require('../domain/errors');

const createChatService = ({ chatRepository, userRepository, privacyService }) => {
  const assertParticipant = (chatId, uid) => {
    if (!isDirectChatParticipant(chatId, uid)) {
      throw new ForbiddenError('You are not a participant of this chat');
    }
  };

  return {
    sendDirectMessage: async (senderUid, payload) => {
      const {
        targetUid,
        text,
        encryptedText,
        iv,
        imageUrl,
        audioUrl,
        stickerUrl,
        animationType,
        messageType,
        clientMessageId,
        tempId,
        isViewOnce,
      } = payload;

      if (senderUid === targetUid) {
        throw new ValidationError('Cannot send a direct message to yourself');
      }

      const userMap = await userRepository.findByUids([senderUid, targetUid]);
      const senderProfile = userMap.get(senderUid);
      const targetProfile = userMap.get(targetUid);
      if (!targetProfile) {
        throw new NotFoundError('Recipient user not found');
      }

      if (privacyService) {
        await privacyService.canUsersInteract(senderUid, targetUid, { targetUser: targetProfile });
      }

      const chatId = buildDirectChatId(senderUid, targetUid);

      // Idempotent persistence: prevent duplicate messages on reconnect retries
      const dedupId = clientMessageId || tempId || null;
      if (dedupId) {
        const existing = await chatRepository.findMessageByClientId(chatId, dedupId);
        if (existing) {
          return {
            chatId,
            message: existing,
            duplicate: true,
            senderProfile: senderProfile || { uid: senderUid, name: 'User', email: '' },
            targetProfile,
          };
        }
      }

      const isEncrypted = Boolean(encryptedText);
      const resolvedType = messageType || (imageUrl ? 'image' : audioUrl ? 'audio' : 'text');

      const messagePayload = {
        senderId: senderUid,
        clientMessageId: dedupId,
        text: isEncrypted ? null : text || null,
        encryptedText: encryptedText || null,
        iv: iv || null,
        isEncrypted,
        imageUrl: imageUrl || null,
        audioUrl: audioUrl || null,
        stickerUrl: stickerUrl || null,
        animationType: animationType || 'static',
        messageType: resolvedType,
        ...(payload.type ? { type: payload.type } : {}),
        ...(payload.roomId ? { roomId: payload.roomId } : {}),
        ...(payload.roomCode ? { roomCode: payload.roomCode } : {}),
        timestamp: Date.now(),
        sent: true,
        seen: false,
        isViewOnce: Boolean(isViewOnce),
        isOpened: false,
      };

      const lastMessagePreview = formatLastMessagePreview({
        text,
        isEncrypted,
        messageType: resolvedType,
        imageUrl,
        audioUrl,
      });

      const savedMessage = await chatRepository.createMessageAndSyncContacts({
        chatId,
        messagePayload,
        senderUid,
        senderProfile: {
          name: senderProfile?.name || payload.senderName || 'User',
          email: senderProfile?.email || '',
          avatar: senderProfile?.avatar || '',
        },
        targetUid,
        targetProfile: {
          name: targetProfile.name || payload.targetName || 'User',
          email: targetProfile.email || '',
          avatar: targetProfile.avatar || '',
        },
        lastMessagePreview,
      });

      return {
        chatId,
        message: savedMessage,
        duplicate: false,
        senderProfile: senderProfile || { uid: senderUid, name: 'User', email: '' },
        targetProfile,
      };
    },

    getMessages: async (uid, chatId, { limit = 50, before = null } = {}) => {
      assertParticipant(chatId, uid);

      const meta = await userRepository.getChatMeta(uid, chatId);
      const clearedAt = meta.clearedAt || 0;
      const deletedMap = meta.deletedMessages || {};

      const rawMessages = await chatRepository.listMessages(chatId, {
        limit,
        before,
        clearedAt,
      });

      return rawMessages.filter((m) => !deletedMap[m.id]);
    },

    clearChat: async (uid, chatId) => {
      assertParticipant(chatId, uid);
      await userRepository.setClearedAt(uid, chatId, Date.now());
    },

    deleteMessage: async (uid, chatId, messageId, type) => {
      assertParticipant(chatId, uid);

      if (type === 'local') {
        await userRepository.markMessageDeletedLocally(uid, chatId, messageId);
        return { deletedGlobally: false };
      }

      const existing = await chatRepository.getMessageById(chatId, messageId);
      if (!existing) throw new NotFoundError('Message not found');
      if (existing.senderId !== uid) {
        throw new ForbiddenError('Only the sender can delete a message for everyone');
      }

      await chatRepository.deleteMessage(chatId, messageId);
      return { deletedGlobally: true };
    },

    resetUnread: async (uid, contactId) => {
      await userRepository.resetContactUnread(uid, contactId);
    },

    markMessagesRead: async (readerUid, { chatId, senderUid }) => {
      assertParticipant(chatId, readerUid);
      assertParticipant(chatId, senderUid);
      const count = await chatRepository.markMessagesRead(chatId, senderUid);
      return { updatedCount: count };
    },

    markMessageOpened: async (uid, { chatId, messageId }) => {
      assertParticipant(chatId, uid);
      const msg = await chatRepository.getMessageById(chatId, messageId);
      if (!msg) throw new NotFoundError('Message not found');

      if (msg.senderId === uid) {
        throw new ForbiddenError('Sender cannot burn their own view-once message');
      }

      if (!msg.isOpened) {
        await chatRepository.markMessageOpened(chatId, messageId, {
          isOpened: true,
          imageUrl: null,
          audioUrl: null,
          text: msg.isViewOnce ? 'Message Viewed' : msg.text,
          encryptedText: null,
          iv: null,
        });
      }
      return { chatId, messageId };
    },
  };
};

module.exports = { createChatService };
