const { sendSuccess } = require('../response');

const createPrivacyController = ({ chatIdService, privacyService }) => ({
  checkChatIdAvailability: async (req, res) => {
    const result = await chatIdService.checkAvailability(req.user.uid, req.query.chatId);
    return sendSuccess(res, result);
  },

  changeChatId: async (req, res) => {
    const result = await chatIdService.changeChatIdOneTime(req.user.uid, req.body.newChatId);
    return sendSuccess(res, result);
  },

  getPrivacy: async (req, res) => {
    const settings = await privacyService.getPrivacySettings(req.user.uid);
    return sendSuccess(res, settings);
  },

  updatePrivacy: async (req, res) => {
    const settings = await privacyService.updatePrivacySettings(req.user.uid, req.body);
    return sendSuccess(res, settings);
  },

  listBlocked: async (req, res) => {
    const blocked = await privacyService.listBlockedUsers(req.user.uid);
    return sendSuccess(res, blocked);
  },

  blockUser: async (req, res) => {
    const record = await privacyService.blockUser(req.user.uid, req.body);
    return sendSuccess(res, record, { statusCode: 201 });
  },

  unblockUser: async (req, res) => {
    const targetUid = req.params.targetUid || req.body?.targetUid;
    const targetChatId = req.body?.targetChatId;
    const result = await privacyService.unblockUser(req.user.uid, { targetUid, targetChatId });
    return sendSuccess(res, result);
  },
});

module.exports = { createPrivacyController };
