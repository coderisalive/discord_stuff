const express = require('express');
const { validate } = require('../middleware/validate');
const {
  syncUserSchema,
  changePasswordSchema,
  resolveIdentifierSchema,
  loginWithChatIdSchema,
} = require('../../domain/validators');
const {
  requestSignupOtpsSchema,
  verifyChannelOtpSchema,
  resendSignupOtpSchema,
  resendSingleChannelOtpSchema,
  completeVerifiedSignupSchema,
} = require('../../domain/privacyValidators');

const createAuthRoutes = ({ authController, protect, authLimiter }) => {
  const router = express.Router();

  router.post(
    '/resolve-identifier',
    authLimiter,
    validate(resolveIdentifierSchema),
    authController.resolveIdentifier,
  );
  router.post(
    '/login-with-chatid',
    authLimiter,
    validate(loginWithChatIdSchema),
    authController.loginWithChatId,
  );
  router.post(
    '/signup/send-otp',
    authLimiter,
    validate(requestSignupOtpsSchema),
    authController.requestSignupOtps,
  );
  router.post(
    '/signup/request-otp',
    authLimiter,
    validate(requestSignupOtpsSchema),
    authController.requestSignupOtps,
  );
  router.post(
    '/signup/verify-email',
    authLimiter,
    validate(verifyChannelOtpSchema),
    authController.verifyEmailOtp,
  );
  router.post(
    '/signup/verify-phone',
    authLimiter,
    validate(verifyChannelOtpSchema),
    authController.verifyMobileOtp,
  );
  router.post(
    '/signup/verify-mobile',
    authLimiter,
    validate(verifyChannelOtpSchema),
    authController.verifyMobileOtp,
  );
  router.post(
    '/signup/resend-email-otp',
    authLimiter,
    validate(resendSingleChannelOtpSchema),
    authController.resendEmailOtp,
  );
  router.post(
    '/signup/resend-phone-otp',
    authLimiter,
    validate(resendSingleChannelOtpSchema),
    authController.resendPhoneOtp,
  );
  router.post(
    '/signup/resend-otp',
    authLimiter,
    validate(resendSignupOtpSchema),
    authController.resendSignupOtp,
  );
  router.post(
    '/signup/complete',
    authLimiter,
    validate(completeVerifiedSignupSchema),
    authController.completeVerifiedSignup,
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
