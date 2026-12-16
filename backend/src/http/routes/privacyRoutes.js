const express = require('express');
const { validate } = require('../middleware/validate');
const {
  chatIdParamSchema,
  changeChatIdSchema,
  updatePrivacySchema,
  blockUserSchema,
} = require('../../domain/privacyValidators');

const createPrivacyRoutes = ({ privacyController, protect, sensitiveLimiter }) => {
  const chatIdRouter = express.Router();
  chatIdRouter.use(protect);
  if (sensitiveLimiter) {
    chatIdRouter.get('/availability', sensitiveLimiter, validate(chatIdParamSchema, 'query'), privacyController.checkChatIdAvailability);
    chatIdRouter.put('/', sensitiveLimiter, validate(changeChatIdSchema), privacyController.changeChatId);
  } else {
    chatIdRouter.get('/availability', validate(chatIdParamSchema, 'query'), privacyController.checkChatIdAvailability);
    chatIdRouter.put('/', validate(changeChatIdSchema), privacyController.changeChatId);
  }

  const privacyRouter = express.Router();
  privacyRouter.use(protect);
  privacyRouter.get('/', privacyController.getPrivacy);
  privacyRouter.put('/', validate(updatePrivacySchema), privacyController.updatePrivacy);
  privacyRouter.get('/blocked', privacyController.listBlocked);
  privacyRouter.post('/block', validate(blockUserSchema), privacyController.blockUser);
  privacyRouter.post('/unblock', validate(blockUserSchema), privacyController.unblockUser);
  privacyRouter.delete('/block/:targetUid', privacyController.unblockUser);

  return { chatIdRouter, privacyRouter };
};

module.exports = { createPrivacyRoutes };
