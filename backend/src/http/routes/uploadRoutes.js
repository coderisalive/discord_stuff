const express = require('express');

const createUploadRoutes = ({ uploadController, uploadMiddleware, protect, uploadLimiter }) => {
  const router = express.Router();

  router.post('/', protect, uploadLimiter, uploadMiddleware, uploadController.uploadMedia);

  return router;
};

module.exports = { createUploadRoutes };
