const express = require('express');
const { validate } = require('../middleware/validate');
const {
  createGroupSchema,
  addGroupMemberSchema,
  paginationQuerySchema,
  deleteMessageParamsSchema,
} = require('../../domain/validators');

const createGroupRoutes = ({ groupController, protect }) => {
  const router = express.Router();

  router.use(protect);

  router.post('/', validate(createGroupSchema), groupController.createGroup);
  router.get('/', groupController.getGroups);
  router.get('/:groupId/members', groupController.getMembers);
  router.post('/:groupId/members', validate(addGroupMemberSchema), groupController.addMember);
  router.get('/:groupId/key', groupController.getKey);
  router.get(
    '/:groupId/messages',
    validate(paginationQuerySchema, 'query'),
    groupController.getMessages,
  );
  router.delete('/:groupId/messages', groupController.clearMessages);
  router.delete(
    '/:groupId/messages/:messageId/:type',
    validate(deleteMessageParamsSchema, 'params'),
    groupController.deleteMessage,
  );

  return router;
};

module.exports = { createGroupRoutes };
