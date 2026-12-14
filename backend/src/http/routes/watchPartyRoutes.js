const express = require('express');
const { validate } = require('../middleware/validate');
const {
  createRoomSchema,
  joinRoomSchema,
  initUploadSchema,
  chunkIndexParamSchema,
} = require('../../domain/watchPartyValidators');

const createWatchPartyRoutes = ({
  watchPartyController,
  chunkUploadMiddleware,
  protect,
  optionalAuth,
  uploadLimiter,
}) => {
  const router = express.Router();

  // Stream endpoint supports either signed HMAC ?token=... or Bearer auth
  router.get('/movies/:movieId/stream', optionalAuth, watchPartyController.streamMovie);

  router.use(protect);

  // Room management
  router.post('/rooms', validate(createRoomSchema), watchPartyController.createRoom);
  router.post('/rooms/join', validate(joinRoomSchema), watchPartyController.joinRoom);
  router.get('/rooms/:roomId', watchPartyController.getRoom);
  router.post('/rooms/:roomId/leave', watchPartyController.leaveRoom);
  router.delete('/rooms/:roomId', watchPartyController.closeRoom);
  router.post('/rooms/:roomId/download-token', watchPartyController.issueDownloadToken);

  // Chunked & resumable uploads
  router.post(
    '/uploads/init',
    uploadLimiter,
    validate(initUploadSchema),
    watchPartyController.initUpload,
  );
  router.put(
    '/uploads/:uploadId/chunks/:chunkIndex',
    validate(chunkIndexParamSchema, 'params'),
    chunkUploadMiddleware,
    watchPartyController.uploadChunk,
  );
  router.get('/uploads/:uploadId/status', watchPartyController.getUploadStatus);
  router.post('/uploads/:uploadId/complete', watchPartyController.completeUpload);
  router.delete('/uploads/:uploadId', watchPartyController.cancelUpload);

  return router;
};

module.exports = { createWatchPartyRoutes };
