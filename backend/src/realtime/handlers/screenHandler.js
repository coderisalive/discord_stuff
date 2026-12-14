const {
  screenJoinSchema,
  screenSignalSchema,
  screenParticipantUpdateSchema,
} = require('../../domain/watchPartyValidators');
const { ROOMS } = require('../rooms');

const registerScreenHandlers = ({ io, socket, screenShareService, logger }) => {
  const uid = socket.data.user.uid;

  const emitError = (ack, err, code = 'SCREEN_ERROR') => {
    const payload = { ok: false, code: err?.code || code, message: err?.message || 'Screen share error' };
    socket.emit('screen:error', payload);
    if (typeof ack === 'function') ack(payload);
  };

  socket.on('screen:join', async (rawData, ack) => {
    const parsed = screenJoinSchema.safeParse(rawData);
    if (!parsed.success) return emitError(ack, new Error('Invalid screen:join payload'), 'VALIDATION_ERROR');
    try {
      const { roomId } = parsed.data;
      const roomState = await screenShareService.joinRoom(uid, roomId);
      socket.join(ROOMS.screenShare(roomId));
      io.to(ROOMS.screenShare(roomId)).emit('screen:room-state', roomState);
      if (typeof ack === 'function') ack({ ok: true, ...roomState });
    } catch (err) {
      logger?.warn('screen:join failed', { uid, error: err });
      emitError(ack, err);
    }
    return undefined;
  });

  socket.on('screen:leave', (rawData, ack) => {
    const roomId = rawData?.roomId;
    if (!roomId) return emitError(ack, new Error('roomId required'), 'VALIDATION_ERROR');
    const roomState = screenShareService.leaveRoom(uid, roomId);
    socket.leave(ROOMS.screenShare(roomId));
    if (roomState) {
      io.to(ROOMS.screenShare(roomId)).emit('screen:room-state', roomState);
      socket.to(ROOMS.screenShare(roomId)).emit('screen:participant-left', { roomId, uid });
    }
    if (typeof ack === 'function') ack({ ok: true });
    return undefined;
  });

  const relaySignal = (eventName, requiredField) => {
    socket.on(eventName, (rawData) => {
      const parsed = screenSignalSchema.safeParse(rawData);
      if (!parsed.success) return;
      if (requiredField && !parsed.data[requiredField]) return;

      try {
        const room = screenShareService.assertMember(uid, parsed.data.roomId);
        if (!room.participants.has(parsed.data.to)) return;

        io.to(ROOMS.user(parsed.data.to)).emit(eventName, {
          roomId: parsed.data.roomId,
          from: uid,
          ...(parsed.data.offer ? { offer: parsed.data.offer } : {}),
          ...(parsed.data.answer ? { answer: parsed.data.answer } : {}),
          ...(parsed.data.candidate ? { candidate: parsed.data.candidate } : {}),
          ...(parsed.data.iceRestart ? { iceRestart: true } : {}),
        });
      } catch (err) {
        emitError(null, err);
      }
    });
  };

  relaySignal('screen:offer', 'offer');
  relaySignal('screen:answer', 'answer');
  relaySignal('screen:ice-candidate', 'candidate');

  socket.on('screen:stop', (rawData) => {
    const roomId = rawData?.roomId;
    if (!roomId) return;
    try {
      const roomState = screenShareService.updateParticipantState(uid, roomId, {
        screenSharing: false,
        hasSystemAudio: false,
      });
      io.to(ROOMS.screenShare(roomId)).emit('screen:stop', { roomId, from: uid });
      io.to(ROOMS.screenShare(roomId)).emit('screen:room-state', roomState);
    } catch (err) {
      emitError(null, err);
    }
  });

  socket.on('screen:participant-update', (rawData) => {
    const parsed = screenParticipantUpdateSchema.safeParse(rawData);
    if (!parsed.success) return;
    try {
      const { roomId, ...updates } = parsed.data;
      const roomState = screenShareService.updateParticipantState(uid, roomId, updates);
      io.to(ROOMS.screenShare(roomId)).emit('screen:room-state', roomState);
    } catch (err) {
      emitError(null, err);
    }
  });
};

module.exports = { registerScreenHandlers };
