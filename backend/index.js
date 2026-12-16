const http = require('http');
const { env } = require('./src/config/env');
const { createApp } = require('./src/app');
const { createSocketServer } = require('./src/realtime/socketServer');
const { initCleanupJob } = require('./src/jobs/cleanupJob');

const startServer = () => {
  const {
    app,
    services,
    repositories,
    mediaStorage,
    movieStorage,
    firebase,
    corsOriginCheck,
    setRealtimeEmitter,
    logger,
  } = createApp();

  const server = http.createServer(app);

  const { io, emitter } = createSocketServer({
    httpServer: server,
    corsOriginCheck,
    getAuth: firebase.getAuth,
    services,
    repositories,
    redisUrl: env.REDIS_URL,
    logger,
  });

  setRealtimeEmitter(emitter);

  const cleanupTask = initCleanupJob({
    uploadRepository: repositories.uploadRepository,
    mediaStorage,
    movieRepository: repositories.movieRepository,
    movieStorage,
    pendingSignupRepository: repositories.pendingSignupRepository,
    logger,
  });

  server.listen(env.PORT, () => {
    logger.info('FreindsFlow server started', { port: env.PORT, env: env.NODE_ENV });
  });

  const shutdown = (signal) => {
    logger.info('Graceful shutdown initiated', { signal });
    cleanupTask?.stop();
    io.close(() => {
      server.close(() => {
        logger.info('HTTP and Socket.IO servers closed cleanly');
        process.exit(0);
      });
    });

    setTimeout(() => {
      logger.warn('Forced shutdown after timeout');
      process.exit(1);
    }, 10000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  return { app, server, io };
};

if (require.main === module) {
  startServer();
}

module.exports = { startServer };
