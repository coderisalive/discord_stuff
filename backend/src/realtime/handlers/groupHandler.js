const { sendGroupMessageSocketSchema } = require('../../domain/validators');
const { ROOMS } = require('../rooms');

const registerGroupHandlers = ({ io, socket, groupService, logger }) => {
  const uid = socket.data.user.uid;

  socket.on('join_group', async (groupId, ack) => {
    try {
      await groupService.assertMember(groupId, uid);
      socket.join(ROOMS.group(groupId));
      if (typeof ack === 'function') ack({ ok: true, groupId });
    } catch (err) {
      if (typeof ack === 'function') ack({ ok: false, error: err.message });
    }
  });

  socket.on('send_group_message', async (rawData, ack) => {
    const parsed = sendGroupMessageSocketSchema.safeParse(rawData);
    if (!parsed.success) {
      const err = { ok: false, error: 'Invalid group message payload' };
      socket.emit('message_error', err);
      if (typeof ack === 'function') ack(err);
      return;
    }

    try {
      const { group, message, duplicate } = await groupService.sendGroupMessage(uid, parsed.data);

      socket.emit('message_persistence_success', {
        tempId: parsed.data.tempId,
        clientMessageId: parsed.data.clientMessageId || parsed.data.tempId,
        realId: message.id,
        duplicate,
      });

      if (!duplicate) {
        socket.to(ROOMS.group(group.id)).emit('receive_group_message', {
          ...message,
          senderUid: uid,
          groupId: group.id,
        });

        // Notify only members of this group instead of all connected sockets
        (group.members || []).forEach((memberUid) => {
          io.to(ROOMS.user(memberUid)).emit('groups_updated', { groupId: group.id });
        });
      }

      if (typeof ack === 'function') ack({ ok: true, id: message.id, duplicate });
    } catch (err) {
      logger?.error('Socket send_group_message error', { uid, error: err });
      const errPayload = { ok: false, error: err.message || 'Failed to send group message' };
      socket.emit('message_error', errPayload);
      if (typeof ack === 'function') ack(errPayload);
    }
  });
};

module.exports = { registerGroupHandlers };
