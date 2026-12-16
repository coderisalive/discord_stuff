const { callTargetSchema, callSignalSchema } = require('../../domain/validators');
const { ROOMS } = require('../rooms');

const registerCallHandlers = ({ io, socket, privacyService, logger }) => {
  const uid = socket.data.user.uid;

  socket.on('call_user', async (rawData) => {
    const parsed = callTargetSchema.safeParse(rawData);
    if (!parsed.success) return;
    const { to, name, avatar, isVideo } = parsed.data;
    if (to === uid) return;

    if (privacyService) {
      try {
        await privacyService.canUsersInteract(uid, to);
      } catch {
        socket.emit('call_error', { error: 'Calling unavailable due to privacy or block settings' });
        return;
      }
    }

    io.to(ROOMS.user(to)).emit('incoming_call', {
      from: uid,
      name: name || socket.data.user.name || 'User',
      avatar: avatar || null,
      isVideo,
    });
    logger?.debug('WebRTC call initiated', { from: uid, to, isVideo });
  });

  socket.on('accept_call', (rawData) => {
    const parsed = callTargetSchema.pick({ to: true }).safeParse(rawData);
    if (!parsed.success) return;
    io.to(ROOMS.user(parsed.data.to)).emit('call_accepted', { from: uid });
  });

  socket.on('reject_call', (rawData) => {
    const parsed = callTargetSchema.pick({ to: true }).safeParse(rawData);
    if (!parsed.success) return;
    io.to(ROOMS.user(parsed.data.to)).emit('call_rejected', { from: uid });
  });

  socket.on('webrtc_offer', (rawData) => {
    const parsed = callSignalSchema.safeParse(rawData);
    if (!parsed.success || !parsed.data.offer) return;
    io.to(ROOMS.user(parsed.data.to)).emit('webrtc_offer', {
      offer: parsed.data.offer,
      from: uid,
    });
  });

  socket.on('webrtc_answer', (rawData) => {
    const parsed = callSignalSchema.safeParse(rawData);
    if (!parsed.success || !parsed.data.answer) return;
    io.to(ROOMS.user(parsed.data.to)).emit('webrtc_answer', {
      answer: parsed.data.answer,
      from: uid,
    });
  });

  socket.on('ice_candidate', (rawData) => {
    const parsed = callSignalSchema.safeParse(rawData);
    if (!parsed.success || !parsed.data.candidate) return;
    io.to(ROOMS.user(parsed.data.to)).emit('ice_candidate', {
      candidate: parsed.data.candidate,
      from: uid,
    });
  });

  socket.on('end_call', (rawData) => {
    const parsed = callTargetSchema.pick({ to: true }).safeParse(rawData);
    if (!parsed.success) return;
    io.to(ROOMS.user(parsed.data.to)).emit('call_ended', { from: uid });
  });
};

module.exports = { registerCallHandlers };
