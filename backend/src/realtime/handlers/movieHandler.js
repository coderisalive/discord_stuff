const {
  createRoomSchema,
  joinRoomSchema,
  movieUploadCompleteSocketSchema,
  movieDownloadProgressSocketSchema,
  movieReadySocketSchema,
  moviePlaybackCommandSchema,
} = require('../../domain/watchPartyValidators');
const { ROOMS } = require('../rooms');

const registerMovieHandlers = ({ io, socket, watchPartyService, logger }) => {
  const uid = socket.data.user.uid;

  const emitError = (ack, err, code = 'MOVIE_ERROR') => {
    const payload = { ok: false, code: err?.code || code, message: err?.message || 'Watch party error' };
    socket.emit('movie:error', payload);
    if (typeof ack === 'function') ack(payload);
  };

  socket.on('movie:ping', (data, ack) => {
    const pong = { clientSentAt: data?.clientSentAt || Date.now(), serverTime: Date.now() };
    socket.emit('movie:pong', pong);
    if (typeof ack === 'function') ack(pong);
  });

  socket.on('movie:room:create', async (rawData, ack) => {
    const parsed = createRoomSchema.safeParse(rawData || {});
    if (!parsed.success) return emitError(ack, new Error('Invalid room options'), 'VALIDATION_ERROR');
    try {
      const snapshot = await watchPartyService.createRoom(uid, parsed.data);
      socket.join(ROOMS.watchParty(snapshot.room.roomId));
      socket.emit('movie:state', snapshot);
      if (typeof ack === 'function') ack({ ok: true, ...snapshot });
    } catch (err) {
      logger?.warn('movie:room:create error', { uid, error: err });
      emitError(ack, err);
    }
    return undefined;
  });

  socket.on('movie:room:join', async (rawData, ack) => {
    const parsed = joinRoomSchema.safeParse(rawData);
    if (!parsed.success) return emitError(ack, new Error('roomId or roomCode required'), 'VALIDATION_ERROR');
    try {
      const snapshot = await watchPartyService.joinRoom(uid, parsed.data);
      socket.join(ROOMS.watchParty(snapshot.room.roomId));
      io.to(ROOMS.watchParty(snapshot.room.roomId)).emit('movie:state', snapshot);
      if (typeof ack === 'function') ack({ ok: true, ...snapshot });
    } catch (err) {
      logger?.warn('movie:room:join error', { uid, error: err });
      emitError(ack, err);
    }
    return undefined;
  });

  socket.on('movie:room:leave', async (rawData, ack) => {
    const roomId = rawData?.roomId;
    if (!roomId) return emitError(ack, new Error('roomId required'), 'VALIDATION_ERROR');
    try {
      const { snapshot, closed } = await watchPartyService.leaveRoom(uid, roomId);
      socket.leave(ROOMS.watchParty(roomId));
      io.to(ROOMS.watchParty(roomId)).emit('movie:state', snapshot);
      if (typeof ack === 'function') ack({ ok: true, closed, ...snapshot });
    } catch (err) {
      emitError(ack, err);
    }
    return undefined;
  });

  socket.on('movie:upload:complete', async (rawData, ack) => {
    const parsed = movieUploadCompleteSocketSchema.safeParse(rawData);
    if (!parsed.success) return emitError(ack, new Error('Invalid payload'), 'VALIDATION_ERROR');
    try {
      const snapshot = await watchPartyService.getRoomState(uid, parsed.data.roomId);
      io.to(ROOMS.watchParty(parsed.data.roomId)).emit('movie:state', snapshot);
      if (typeof ack === 'function') ack({ ok: true, ...snapshot });
    } catch (err) {
      emitError(ack, err);
    }
    return undefined;
  });

  socket.on('movie:download:progress', async (rawData, ack) => {
    const parsed = movieDownloadProgressSocketSchema.safeParse(rawData);
    if (!parsed.success) return emitError(ack, new Error('Invalid download progress'), 'VALIDATION_ERROR');
    try {
      const { roomId, status, progress, bytesPerSecond } = parsed.data;
      const snapshot = await watchPartyService.updateDownloadProgress(uid, roomId, {
        status,
        progress,
        bytesPerSecond,
      });
      io.to(ROOMS.watchParty(roomId)).emit('movie:state', snapshot);
      if (typeof ack === 'function') ack({ ok: true });
    } catch (err) {
      emitError(ack, err);
    }
    return undefined;
  });

  socket.on('movie:ready', async (rawData, ack) => {
    const parsed = movieReadySocketSchema.safeParse(rawData);
    if (!parsed.success) return emitError(ack, new Error('Invalid ready payload'), 'VALIDATION_ERROR');
    try {
      const { roomId, verified, ready } = parsed.data;
      const snapshot = await watchPartyService.setParticipantReady(uid, roomId, {
        verified,
        ready,
      });
      io.to(ROOMS.watchParty(roomId)).emit('movie:state', snapshot);
      if (typeof ack === 'function') ack({ ok: true, ...snapshot });
    } catch (err) {
      emitError(ack, err);
    }
    return undefined;
  });

  const bindPlaybackEvent = (eventName, eventType) => {
    socket.on(eventName, async (rawData, ack) => {
      const parsed = moviePlaybackCommandSchema.safeParse(rawData);
      if (!parsed.success) return emitError(ack, new Error(`Invalid ${eventName} payload`), 'VALIDATION_ERROR');
      try {
        const { roomId, position, playbackRate, eventId } = parsed.data;
        const { snapshot, duplicate } = await watchPartyService.handlePlaybackCommand(uid, roomId, {
          eventType,
          position,
          playbackRate,
          eventId,
        });
        if (!duplicate) {
          io.to(ROOMS.watchParty(roomId)).emit('movie:state', snapshot);
        }
        if (typeof ack === 'function') ack({ ok: true, duplicate, ...snapshot });
      } catch (err) {
        emitError(ack, err);
      }
      return undefined;
    });
  };

  bindPlaybackEvent('movie:play', 'play');
  bindPlaybackEvent('movie:pause', 'pause');
  bindPlaybackEvent('movie:seek', 'seek');
  bindPlaybackEvent('movie:rate', 'rate');
  bindPlaybackEvent('movie:ended', 'ended');

  socket.on('movie:sync:request', async (rawData, ack) => {
    const roomId = rawData?.roomId;
    if (!roomId) return emitError(ack, new Error('roomId required'), 'VALIDATION_ERROR');
    try {
      const snapshot = await watchPartyService.getRoomState(uid, roomId);
      socket.join(ROOMS.watchParty(roomId));
      socket.emit('movie:state', snapshot);
      if (typeof ack === 'function') ack({ ok: true, ...snapshot });
    } catch (err) {
      emitError(ack, err);
    }
    return undefined;
  });
};

module.exports = { registerMovieHandlers };
