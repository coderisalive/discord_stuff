const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const axios = require('axios');
const { env } = require('./config/env');
const { logger: defaultLogger } = require('./infrastructure/logger');
const {
  admin,
  getFirestore,
  getAuth,
  isFirebaseConfigured,
} = require('./infrastructure/firebaseAdmin');
const { createImagekitStorage } = require('./infrastructure/imagekitStorage');
const { createLocalMovieStorage } = require('./infrastructure/movieStorage');
const { createMediaProbe } = require('./infrastructure/mediaProbe');
const { createUserRepository } = require('./repositories/userRepository');
const { createChatRepository } = require('./repositories/chatRepository');
const { createGroupRepository } = require('./repositories/groupRepository');
const { createUploadRepository } = require('./repositories/uploadRepository');
const { createGameRepository } = require('./repositories/gameRepository');
const { createMovieRepository } = require('./repositories/movieRepository');
const { createWatchPartyRepository } = require('./repositories/watchPartyRepository');
const { createAuthService } = require('./services/authService');
const { createUserService } = require('./services/userService');
const { createChatService } = require('./services/chatService');
const { createGroupService } = require('./services/groupService');
const { createUploadService } = require('./services/uploadService');
const { createGameService } = require('./services/gameService');
const { createWatchPartyService } = require('./services/watchPartyService');
const { createMovieUploadService } = require('./services/movieUploadService');
const { createScreenShareService } = require('./services/screenShareService');
const {
  createAuthMiddleware,
  createOptionalAuthMiddleware,
} = require('./http/middleware/authMiddleware');
const { createErrorHandler } = require('./http/middleware/errorHandler');
const { createLimiters } = require('./http/middleware/rateLimiter');
const { createAuthController } = require('./http/controllers/authController');
const { createUserController } = require('./http/controllers/userController');
const { createChatController } = require('./http/controllers/chatController');
const { createGroupController } = require('./http/controllers/groupController');
const {
  createUploadController,
  createUploadMiddleware,
} = require('./http/controllers/uploadController');
const { createHealthController } = require('./http/controllers/healthController');
const {
  createWatchPartyController,
  createChunkUploadMiddleware,
} = require('./http/controllers/watchPartyController');
const { createApiRouter } = require('./http/routes');
const { NotFoundError } = require('./domain/errors');

const createCorsOriginCheck = (config = env) => (origin, callback) => {
  if (!origin) return callback(null, true);
  if (config.corsAllowedOrigins.includes(origin)) return callback(null, true);
  if (config.corsAllowedPatterns.some((pattern) => pattern.test(origin))) {
    return callback(null, true);
  }
  return callback(new Error('Not allowed by CORS'));
};

/**
 * Composes the Express application with injectable dependencies for testability.
 */
const createApp = (overrides = {}) => {
  const logger = overrides.logger || defaultLogger;
  const config = overrides.env || env;
  const firebase = overrides.firebase || {
    admin,
    getFirestore,
    getAuth,
    isFirebaseConfigured,
  };
  const mediaStorage = overrides.mediaStorage || createImagekitStorage();
  const movieStorage =
    overrides.movieStorage || createLocalMovieStorage({ rootDir: config.MOVIE_STORAGE_DIR });
  const mediaProbe =
    overrides.mediaProbe ||
    createMediaProbe({ ffprobePath: config.FFPROBE_PATH || 'ffprobe', logger });

  const repositories = overrides.repositories || {
    userRepository: createUserRepository({ getFirestore: firebase.getFirestore }),
    chatRepository: createChatRepository({
      getFirestore: firebase.getFirestore,
      admin: firebase.admin,
    }),
    groupRepository: createGroupRepository({
      getFirestore: firebase.getFirestore,
      admin: firebase.admin,
    }),
    uploadRepository: createUploadRepository({ getFirestore: firebase.getFirestore }),
    gameRepository: createGameRepository({ getFirestore: firebase.getFirestore }),
    movieRepository: createMovieRepository({ getFirestore: firebase.getFirestore }),
    watchPartyRepository: createWatchPartyRepository({ getFirestore: firebase.getFirestore }),
  };

  const watchPartyService =
    overrides.services?.watchPartyService ||
    createWatchPartyService({
      watchPartyRepository: repositories.watchPartyRepository,
      movieRepository: repositories.movieRepository,
      movieStorage,
      userRepository: repositories.userRepository,
      roomTtlMs: config.MOVIE_TTL_MS,
      logger,
    });

  const movieUploadService =
    overrides.services?.movieUploadService ||
    createMovieUploadService({
      movieStorage,
      mediaProbe,
      movieRepository: repositories.movieRepository,
      watchPartyService,
      downloadSecret: config.MOVIE_DOWNLOAD_SECRET,
      maxFileBytes: config.MOVIE_MAX_BYTES,
      maxChunkBytes: config.MOVIE_CHUNK_MAX_BYTES,
      movieTtlMs: config.MOVIE_TTL_MS,
      logger,
    });

  const screenShareService =
    overrides.services?.screenShareService ||
    createScreenShareService({ userRepository: repositories.userRepository });

  const services = overrides.services || {
    authService: createAuthService({
      userRepository: repositories.userRepository,
      getAuth: firebase.getAuth,
      httpClient: overrides.httpClient || axios,
      firebaseApiKey: config.FIREBASE_API_KEY,
    }),
    userService: createUserService({
      userRepository: repositories.userRepository,
      mediaStorage,
      logger,
    }),
    chatService: createChatService({
      chatRepository: repositories.chatRepository,
      userRepository: repositories.userRepository,
    }),
    groupService: createGroupService({
      groupRepository: repositories.groupRepository,
      userRepository: repositories.userRepository,
    }),
    uploadService: createUploadService({
      mediaStorage,
      uploadRepository: repositories.uploadRepository,
      maxBytes: config.UPLOAD_MAX_BYTES,
      logger,
    }),
    gameService: createGameService({
      gameRepository: repositories.gameRepository,
      ttlMs: config.GAME_TTL_MS,
    }),
    watchPartyService,
    movieUploadService,
    screenShareService,
  };

  let realtimeEmitter = overrides.realtimeEmitter || null;
  const setRealtimeEmitter = (emitter) => {
    realtimeEmitter = emitter;
  };
  const getRealtimeEmitter = () => realtimeEmitter;

  const controllers = {
    auth: createAuthController({ authService: services.authService }),
    user: createUserController({ userService: services.userService }),
    chat: createChatController({
      chatService: services.chatService,
      getRealtimeEmitter,
    }),
    group: createGroupController({
      groupService: services.groupService,
      getRealtimeEmitter,
    }),
    upload: createUploadController({ uploadService: services.uploadService }),
    watchParty: createWatchPartyController({
      watchPartyService: services.watchPartyService,
      movieUploadService: services.movieUploadService,
      getRealtimeEmitter,
    }),
    health: createHealthController({
      isFirebaseConfigured: firebase.isFirebaseConfigured,
      isMediaConfigured: mediaStorage.isConfigured,
    }),
  };

  const protect = createAuthMiddleware({ getAuth: firebase.getAuth });
  const optionalAuth = createOptionalAuthMiddleware({ getAuth: firebase.getAuth });
  const limiters = overrides.limiters || createLimiters();
  const uploadMiddleware = createUploadMiddleware(config.UPLOAD_MAX_BYTES);
  const chunkUploadMiddleware = createChunkUploadMiddleware(config.MOVIE_CHUNK_MAX_BYTES);
  const corsOriginCheck = createCorsOriginCheck(config);

  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(
    cors({
      origin: corsOriginCheck,
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
      credentials: true,
      exposedHeaders: ['Content-Range', 'Accept-Ranges', 'X-Content-Sha256'],
    }),
  );
  app.use(express.json({ limit: '1mb' }));

  app.get('/', (req, res) => {
    res.status(200).json({
      success: true,
      data: { service: 'BIT CHATHUB API', version: 'v1', status: 'live' },
    });
  });

  const apiRouter = createApiRouter({
    controllers,
    protect,
    optionalAuth,
    limiters,
    uploadMiddleware,
    chunkUploadMiddleware,
  });

  // Versioned primary API + backward-compatible /api alias
  app.use('/api/v1', limiters.apiLimiter, apiRouter);
  app.use('/api', limiters.apiLimiter, apiRouter);
  app.use(
    '/health',
    createHealthController({
      isFirebaseConfigured: firebase.isFirebaseConfigured,
      isMediaConfigured: mediaStorage.isConfigured,
    }).liveness,
  );

  app.use((req, res, next) => {
    next(new NotFoundError(`Route ${req.method} ${req.originalUrl} not found`));
  });

  app.use(
    createErrorHandler({
      logger,
      isProduction: config.NODE_ENV === 'production',
    }),
  );

  return {
    app,
    services,
    repositories,
    mediaStorage,
    movieStorage,
    firebase,
    corsOriginCheck,
    setRealtimeEmitter,
    logger,
  };
};

module.exports = { createApp, createCorsOriginCheck };
