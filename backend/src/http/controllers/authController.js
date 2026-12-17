const { sendSuccess } = require('../response');

const createAuthController = ({ authService, signupOtpService }) => ({
  sync: async (req, res) => {
    const { user, created } = await authService.syncUser(req.user, req.body);
    return sendSuccess(res, user, { statusCode: created ? 201 : 200 });
  },

  getMe: async (req, res) => {
    const user = await authService.getMe(req.user.uid);
    return sendSuccess(res, user);
  },

  changePassword: async (req, res) => {
    const result = await authService.changePassword(req.user, req.body);
    return sendSuccess(res, result);
  },

  resolveIdentifier: async (req, res) => {
    const result = await authService.resolveIdentifier(req.body.identifier);
    return sendSuccess(res, result);
  },

  loginWithChatId: async (req, res) => {
    const result = await authService.loginWithChatId(req.body);
    return sendSuccess(res, result);
  },

  requestSignupOtps: async (req, res) => {
    const result = await signupOtpService.requestSignupOtps(req.body);
    return sendSuccess(res, result, { statusCode: result.partialDelivery ? 207 : 200 });
  },

  verifyEmailOtp: async (req, res) => {
    const result = await signupOtpService.verifyChannelOtp({
      sessionId: req.body.sessionId,
      channel: 'email',
      otp: req.body.otp,
    });
    return sendSuccess(res, result);
  },

  verifyMobileOtp: async (req, res) => {
    const result = await signupOtpService.verifyChannelOtp({
      sessionId: req.body.sessionId,
      channel: 'phone',
      otp: req.body.otp,
    });
    return sendSuccess(res, result);
  },

  resendEmailOtp: async (req, res) => {
    const result = await signupOtpService.resendOtp({
      sessionId: req.body.sessionId,
      channel: 'email',
    });
    return sendSuccess(res, result);
  },

  resendPhoneOtp: async (req, res) => {
    const result = await signupOtpService.resendOtp({
      sessionId: req.body.sessionId,
      channel: 'phone',
    });
    return sendSuccess(res, result);
  },

  resendSignupOtp: async (req, res) => {
    const result = await signupOtpService.resendOtp(req.body);
    return sendSuccess(res, result);
  },

  completeVerifiedSignup: async (req, res) => {
    const result = await signupOtpService.completeSignup(req.body);
    return sendSuccess(res, result, { statusCode: 201 });
  },
});

module.exports = { createAuthController };
