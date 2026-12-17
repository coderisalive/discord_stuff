const { Server } = require('socket.io');
const { createSocketAuthMiddleware } = require('./socketAuth');
const { registerChatHandlers } = require('./handlers/chatHandler');
const { registerGroupHandlers } = require('./handlers/groupHandler');
const { registerCallHandlers } = require('./handlers/callHandler');
const { registerGameHandlers } = require('./handlers/gameHandler');
const { registerMovieHandlers } = require('./handlers/movieHandler');
const { registerScreenHandlers } = require('./handlers/screenHandler');
const { ROOMS } = require('./rooms');

const createSocketServer = ({
  httpServer,
  corsOriginCheck,
  getAuth,
  services,
  repositories,
  redisUrl,
  logger,
}) => {
  const io = new Server(httpServer, {
    cors: {
      origin: corsOriginCheck,
      methods: ['GET', 'POST'],
      credentials: true,
    },
    pingTimeout: 20000,
    pingInterval: 25000,
  });

  if (redisUrl) {
    try {
      const { createAdapter } = require('@socket.io/redis-adapter');
      const { createClient } = require('redis');
      const pubClient = createClient({ url: redisUrl });
      const subClient = pubClient.duplicate();
      Promise.all([pubClient.connect(), subClient.connect()])
        .then(() => {
          io.adapter(createAdapter(pubClient, subClient));
          logger?.info('Socket.IO Redis adapter attached');
        })
        .catch((err) => {
          logger?.error('Failed to connect Socket.IO Redis adapter', { error: err });
        });
    } catch (err) {
      logger?.warn('REDIS_URL set but @socket.io/redis-adapter or redis package is not installed', {
        error: err,
      });
    }
  }

  const activeSocketsByUser = new Map();
  const activeCalls = new Map();

  io.use(createSocketAuthMiddleware({ getAuth, logger }));

  // Authoritative 2-second drift correction heartbeat for active Watch Parties
  const syncInterval = services.watchPartyService
    ? setInterval(() => {
        const snapshots = services.watchPartyService.getPlayingRoomSyncSnapshots();
        snapshots.forEach((syncPayload) => {
          io.to(ROOMS.watchParty(syncPayload.roomId)).emit('movie:sync', syncPayload);
        });
      }, 2000)
    : null;
  syncInterval?.unref?.();

  const origClose = io.close.bind(io);
  io.close = (cb) => {
    if (syncInterval) clearInterval(syncInterval);
    return origClose(cb);
  };

  io.on('connection', (socket) => {
    const uid = socket.data.user.uid;
    socket.join(ROOMS.user(uid));

    if (!activeSocketsByUser.has(uid)) {
      activeSocketsByUser.set(uid, new Set());
    }
    const sockets = activeSocketsByUser.get(uid);
    const wasOffline = sockets.size === 0;
    sockets.add(socket.id);

    if (wasOffline) {
      socket.broadcast.emit('presence_update', { uid, online: true });
    }

    socket.on('join', (_data, ack) => {
      socket.join(ROOMS.user(uid));
      if (typeof ack === 'function') {
        ack({ ok: true, uid, onlineUsers: [...activeSocketsByUser.keys()] });
      }
    });

    registerChatHandlers({
      io,
      socket,
      chatService: services.chatService,
      groupService: services.groupService,
      userService: services.userService,
      logger,
    });

    registerGroupHandlers({
      io,
      socket,
      groupService: services.groupService,
      logger,
    });

    registerCallHandlers({
      io,
      socket,
      privacyService: services.privacyService,
      activeCalls,
      logger,
    });

    registerGameHandlers({
      io,
      socket,
      gameService: services.gameService,
      chatRepository: repositories.chatRepository,
      userRepository: repositories.userRepository,
      privacyService: services.privacyService,
      logger,
    });

    if (services.watchPartyService) {
      registerMovieHandlers({
        io,
        socket,
        watchPartyService: services.watchPartyService,
        logger,
      });
    }

    if (services.screenShareService) {
      registerScreenHandlers({
        io,
        socket,
        screenShareService: services.screenShareService,
        logger,
      });
    }

    socket.on('disconnect', async () => {
      const userSockets = activeSocketsByUser.get(uid);
      let fullyOffline = false;
      if (userSockets) {
        userSockets.delete(socket.id);
        if (userSockets.size === 0) {
          activeSocketsByUser.delete(uid);
          fullyOffline = true;
          socket.broadcast.emit('presence_update', { uid, online: false });
        }
      }

      if (fullyOffline) {
        for (const [key, call] of activeCalls.entries()) {
          if (call.callerUid === uid || call.calleeUid === uid) {
            const partnerUid = call.callerUid === uid ? call.calleeUid : call.callerUid;
            activeCalls.delete(key);
            io.to(ROOMS.user(partnerUid)).emit('call_ended', { from: uid });
          }
        }
        if (services.watchPartyService) {
          const affected = await services.watchPartyService
            .handleSocketDisconnect(uid)
            .catch(() => []);
          affected.forEach((snap) => {
            io.to(ROOMS.watchParty(snap.room.roomId)).emit('movie:state', snap);
          });
        }
        if (services.screenShareService) {
          const affectedScreens = services.screenShareService.leaveAllForUser(uid);
          affectedScreens.forEach((roomState) => {
            io.to(ROOMS.screenShare(roomState.roomId)).emit('screen:room-state', roomState);
            io.to(ROOMS.screenShare(roomState.roomId)).emit('screen:participant-left', {
              roomId: roomState.roomId,
              uid,
            });
          });
        }
      }
    });
  });

  const emitter = {
    toUser: (uid, event, payload) => io.to(ROOMS.user(uid)).emit(event, payload),
    toChat: (chatId, event, payload) => io.to(ROOMS.chat(chatId)).emit(event, payload),
    toGroup: (groupId, event, payload) => io.to(ROOMS.group(groupId)).emit(event, payload),
    toWatchParty: (roomId, event, payload) => io.to(ROOMS.watchParty(roomId)).emit(event, payload),
    toScreenShare: (roomId, event, payload) => io.to(ROOMS.screenShare(roomId)).emit(event, payload),
    getOnlineUserIds: () => [...activeSocketsByUser.keys()],
  };

  return { io, emitter };
};

module.exports = { createSocketServer };
