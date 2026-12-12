const express = require('express');
const { validate } = require('../middleware/validate');
const {
  paginationQuerySchema,
  deleteMessageParamsSchema,
  resetUnreadSchema,
} = require('../../domain/validators');

const createChatRoutes = ({ chatController, protect }) => {
  const router = express.Router();

  router.use(protect);

  router.post('/reset-unread', validate(resetUnreadSchema), chatController.resetUnread);
  router.get('/:chatId', validate(paginationQuerySchema, 'query'), chatController.getMessages);
  router.delete('/:chatId', chatController.clearChat);
  router.delete(
    '/:chatId/:messageId/:type',
    validate(deleteMessageParamsSchema, 'params'),
    chatController.deleteMessage,
  );

  return router;
};

module.exports = { createChatRoutes };
