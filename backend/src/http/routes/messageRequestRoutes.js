const express = require('express');
const { validate } = require('../middleware/validate');
const {
  startDirectConversationSchema,
  sendMessageRequestSchema,
  respondMessageRequestSchema,
  listRequestsQuerySchema,
} = require('../../domain/privacyValidators');

const createMessageRequestRoutes = ({ messageRequestController, protect, sensitiveLimiter }) => {
  const conversationRouter = express.Router();
  conversationRouter.use(protect);
  conversationRouter.post(
    '/direct',
    validate(startDirectConversationSchema),
    messageRequestController.startDirectConversation,
  );

  const requestRouter = express.Router();
  requestRouter.use(protect);
  requestRouter.get('/', validate(listRequestsQuerySchema, 'query'), messageRequestController.listRequests);
  if (sensitiveLimiter) {
    requestRouter.post('/', sensitiveLimiter, validate(sendMessageRequestSchema), messageRequestController.sendRequest);
  } else {
    requestRouter.post('/', validate(sendMessageRequestSchema), messageRequestController.sendRequest);
  }
  requestRouter.post(
    '/:requestId/respond',
    validate(respondMessageRequestSchema),
    messageRequestController.respondToRequest,
  );

  return { conversationRouter, requestRouter };
};

module.exports = { createMessageRequestRoutes };
