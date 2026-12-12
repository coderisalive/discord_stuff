const express = require('express');
const { validate } = require('../middleware/validate');
const {
  syncUserSchema,
  changePasswordSchema,
  resolveIdentifierSchema,
} = require('../../domain/validators');

const createAuthRoutes = ({ authController, protect, authLimiter }) => {
  const router = express.Router();

  router.post(
    '/resolve-identifier',
    authLimiter,
    validate(resolveIdentifierSchema),
    authController.resolveIdentifier,
  );
  router.post('/sync', protect, validate(syncUserSchema), authController.sync);
  router.get('/me', protect, authController.getMe);
  router.put(
    '/change-password',
    protect,
    authLimiter,
    validate(changePasswordSchema),
    authController.changePassword,
  );

  return router;
};

module.exports = { createAuthRoutes };
