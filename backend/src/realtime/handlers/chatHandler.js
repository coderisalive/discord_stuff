const {
  sendDirectMessageSocketSchema,
  markReadSocketSchema,
  markOpenedSocketSchema,
} = require('../../domain/validators');
const { isDirectChatParticipant } = require('../../domain/chatId');
const { ROOMS } = require('../rooms');

const registerChatHandlers = ({ io, socket, chatService, groupService, userService, logger }) => {
  const uid = socket.data.user.uid;

  socket.on('join_chat_room', (chatId, ack) => {
    if (!isDirectChatParticipant(chatId, uid)) {
      if (typeof ack === 'function') ack({ ok: false, error: 'Forbidden chat room' });
      return;
    }
    socket.join(ROOMS.chat(chatId));
    if (typeof ack === 'function') ack({ ok: true, chatId });
  });

  socket.on('typing', ({ chatId, targetUid, isGroup, isTyping } = {}) => {
    if (!chatId && !targetUid) return;
    if (isGroup && chatId) {
      socket.to(ROOMS.group(chatId)).emit('user_typing', { chatId, uid, isTyping: Boolean(isTyping) });
    } else if (targetUid) {
      io.to(ROOMS.user(targetUid)).emit('user_typing', { chatId, uid, isTyping: Boolean(isTyping) });
    }
  });

  socket.on('send_message', async (rawData, ack) => {
    const parsed = sendDirectMessageSocketSchema.safeParse(rawData);
    if (!parsed.success) {
      const err = { ok: false, error: 'Invalid message payload' };
      socket.emit('message_error', err);
      if (typeof ack === 'function') ack(err);
      return;
    }

    try {
      const result = await chatService.sendDirectMessage(uid, parsed.data);
      const { chatId, message, duplicate, senderProfile, targetProfile } = result;

      socket.emit('message_persistence_success', {
        tempId: parsed.data.tempId,
        clientMessageId: parsed.data.clientMessageId || parsed.data.tempId,
        realId: message.id,
        duplicate,
      });

      if (!duplicate) {
        const relayPayload = {
          ...message,
          senderUid: uid,
          senderEmail: senderProfile.email || socket.data.user.email || '',
          senderName: senderProfile.name,
          targetUid: parsed.data.targetUid,
          chatId,
        };

        io.to(ROOMS.user(parsed.data.targetUid)).emit('receive_message', relayPayload);
        // Sync sender's other connected devices without duplicating on originating socket
        socket.to(ROOMS.user(uid)).emit('receive_message', relayPayload);

        io.to(ROOMS.user(parsed.data.targetUid)).emit('contacts_updated');
        io.to(ROOMS.user(uid)).emit('contacts_updated');
      }

      if (typeof ack === 'function') {
        ack({ ok: true, id: message.id, chatId, duplicate, targetName: targetProfile.name });
      }
    } catch (err) {
      logger?.error('Socket send_message error', { uid, error: err });
      const errPayload = { ok: false, error: err.message || 'Failed to send message' };
      socket.emit('message_error', errPayload);
      if (typeof ack === 'function') ack(errPayload);
    }
  });

  socket.on('mark_read', async (rawData, ack) => {
    const parsed = markReadSocketSchema.safeParse(rawData);
    if (!parsed.success) {
      if (typeof ack === 'function') ack({ ok: false, error: 'Invalid mark_read payload' });
      return;
    }

    try {
      const { chatId, senderUid } = parsed.data;
      const { updatedCount } = await chatService.markMessagesRead(uid, { chatId, senderUid });
      if (updatedCount > 0) {
        io.to(ROOMS.user(senderUid)).emit('messages_read', { chatId, targetUid: uid });
      }
      if (typeof ack === 'function') ack({ ok: true, updatedCount });
    } catch (err) {
      logger?.error('Socket mark_read error', { uid, error: err });
      if (typeof ack === 'function') ack({ ok: false, error: err.message });
    }
  });

  socket.on('mark_opened', async (rawData, ack) => {
    const parsed = markOpenedSocketSchema.safeParse(rawData);
    if (!parsed.success) {
      if (typeof ack === 'function') ack({ ok: false, error: 'Invalid mark_opened payload' });
      return;
    }

    try {
      const { chatId, messageId, isGroup } = parsed.data;
      if (isGroup) {
        await groupService.markMessageOpened(uid, { groupId: chatId, messageId });
        io.to(ROOMS.group(chatId)).emit('message_opened', { chatId, messageId, isGroup: true });
      } else {
        await chatService.markMessageOpened(uid, { chatId, messageId });
        io.to(ROOMS.chat(chatId)).emit('message_opened', { chatId, messageId, isGroup: false });
      }
      if (typeof ack === 'function') ack({ ok: true });
    } catch (err) {
      logger?.error('Socket mark_opened error', { uid, error: err });
      if (typeof ack === 'function') ack({ ok: false, error: err.message });
    }
  });

  socket.on('update_profile', async (rawData) => {
    try {
      // Only broadcast verified user profile to their contacts (never trust arbitrary fields)
      const contacts = await userService.getContacts(uid);
      const safePayload = {
        uid,
        name: typeof rawData?.name === 'string' ? rawData.name : undefined,
        avatar: typeof rawData?.avatar === 'string' ? rawData.avatar : undefined,
      };
      contacts.forEach((contact) => {
        io.to(ROOMS.user(contact.uid)).emit('profile_updated', safePayload);
      });
      io.to(ROOMS.user(uid)).emit('profile_updated', safePayload);
    } catch (err) {
      logger?.error('Socket update_profile broadcast error', { uid, error: err });
    }
  });
};

module.exports = { registerChatHandlers };
