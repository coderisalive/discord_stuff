const express = require('express');
const { createAuthRoutes } = require('./authRoutes');
const { createUserRoutes } = require('./userRoutes');
const { createChatRoutes } = require('./chatRoutes');
const { createGroupRoutes } = require('./groupRoutes');
const { createUploadRoutes } = require('./uploadRoutes');
const { createHealthRoutes } = require('./healthRoutes');
const { createWatchPartyRoutes } = require('./watchPartyRoutes');

const createApiRouter = ({
  controllers,
  protect,
  optionalAuth,
  limiters,
  uploadMiddleware,
  chunkUploadMiddleware,
}) => {
  const router = express.Router();

  router.use('/health', createHealthRoutes({ healthController: controllers.health }));
  router.use(
    '/auth',
    createAuthRoutes({
      authController: controllers.auth,
      protect,
      authLimiter: limiters.authLimiter,
    }),
  );
  router.use('/users', createUserRoutes({ userController: controllers.user, protect }));
  router.use('/messages', createChatRoutes({ chatController: controllers.chat, protect }));
  router.use('/groups', createGroupRoutes({ groupController: controllers.group, protect }));
  router.use(
    '/upload',
    createUploadRoutes({
      uploadController: controllers.upload,
      uploadMiddleware,
      protect,
      uploadLimiter: limiters.uploadLimiter,
    }),
  );
  router.use(
    '/watch-party',
    createWatchPartyRoutes({
      watchPartyController: controllers.watchParty,
      chunkUploadMiddleware,
      protect,
      optionalAuth,
      uploadLimiter: limiters.uploadLimiter,
    }),
  );

  return router;
};

module.exports = { createApiRouter };
