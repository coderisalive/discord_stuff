const express = require('express');
const { createAuthRoutes } = require('./authRoutes');
const { createUserRoutes } = require('./userRoutes');
const { createChatRoutes } = require('./chatRoutes');
const { createGroupRoutes } = require('./groupRoutes');
const { createUploadRoutes } = require('./uploadRoutes');
const { createHealthRoutes } = require('./healthRoutes');
const { createWatchPartyRoutes } = require('./watchPartyRoutes');
const { createPrivacyRoutes } = require('./privacyRoutes');
const { createMessageRequestRoutes } = require('./messageRequestRoutes');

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
  router.use(
    '/users',
    createUserRoutes({
      userController: controllers.user,
      protect,
      searchLimiter: limiters.searchLimiter || limiters.apiLimiter,
    }),
  );
  if (controllers.privacy) {
    const { chatIdRouter, privacyRouter } = createPrivacyRoutes({
      privacyController: controllers.privacy,
      protect,
      sensitiveLimiter: limiters.authLimiter,
    });
    router.use('/chat-id', chatIdRouter);
    router.use('/privacy', privacyRouter);
  }
  if (controllers.messageRequest) {
    const { conversationRouter, requestRouter } = createMessageRequestRoutes({
      messageRequestController: controllers.messageRequest,
      protect,
      sensitiveLimiter: limiters.authLimiter,
    });
    router.use('/conversations', conversationRouter);
    router.use('/message-requests', requestRouter);
  }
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
