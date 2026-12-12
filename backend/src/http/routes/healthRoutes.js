const express = require('express');

const createHealthRoutes = ({ healthController }) => {
  const router = express.Router();

  router.get('/', healthController.liveness);
  router.get('/live', healthController.liveness);
  router.get('/ready', healthController.readiness);

  return router;
};

module.exports = { createHealthRoutes };
