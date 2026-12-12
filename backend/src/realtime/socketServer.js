const { Server } = require('socket.io');
const { createSocketAuthMiddleware } = require('./socketAuth');
const { registerChatHandlers } = require('./handlers/chatHandler');
const { registerGroupHandlers } = require('./handlers/groupHandler');
const { registerCallHandlers } = require('./handlers/callHandler');
const { registerGameHandlers } = require('./handlers/gameHandler');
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

  // Optional horizontal scaling hook: attach Redis adapter when REDIS_URL is configured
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

  // Multi-tab safe presence tracking: uid -> Set<socketId>
  const activeSocketsByUser = new Map();

  io.use(createSocketAuthMiddleware({ getAuth, logger }));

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

    logger?.debug('Socket connected', { socketId: socket.id, uid });

    // Backward-compatible 'join' ack (identity always comes from verified socket.data.user)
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

    registerCallHandlers({ io, socket, logger });

    registerGameHandlers({
      io,
      socket,
      gameService: services.gameService,
      chatRepository: repositories.chatRepository,
      userRepository: repositories.userRepository,
      logger,
    });

    socket.on('disconnect', () => {
      const userSockets = activeSocketsByUser.get(uid);
      if (userSockets) {
        userSockets.delete(socket.id);
        if (userSockets.size === 0) {
          activeSocketsByUser.delete(uid);
          socket.broadcast.emit('presence_update', { uid, online: false });
        }
      }
      logger?.debug('Socket disconnected', { socketId: socket.id, uid });
    });
  });

  const emitter = {
    toUser: (uid, event, payload) => io.to(ROOMS.user(uid)).emit(event, payload),
    toChat: (chatId, event, payload) => io.to(ROOMS.chat(chatId)).emit(event, payload),
    toGroup: (groupId, event, payload) => io.to(ROOMS.group(groupId)).emit(event, payload),
    getOnlineUserIds: () => [...activeSocketsByUser.keys()],
  };

  return { io, emitter };
};

module.exports = { createSocketServer };
