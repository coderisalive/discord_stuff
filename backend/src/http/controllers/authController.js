const { sendSuccess } = require('../response');

const createAuthController = ({ authService }) => ({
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
});

module.exports = { createAuthController };
