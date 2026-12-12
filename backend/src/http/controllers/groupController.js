const { sendSuccess } = require('../response');

const createGroupController = ({ groupService, getRealtimeEmitter }) => ({
  createGroup: async (req, res) => {
    const { group, members } = await groupService.createGroup(req.user.uid, req.body);
    members.forEach((memberUid) => {
      getRealtimeEmitter()?.toUser(memberUid, 'groups_updated', { groupId: group.id });
    });
    return sendSuccess(res, { group }, { statusCode: 201 });
  },

  getGroups: async (req, res) => {
    const groups = await groupService.getUserGroups(req.user.uid);
    return sendSuccess(res, groups);
  },

  getMembers: async (req, res) => {
    const members = await groupService.getGroupMembers(req.user.uid, req.params.groupId);
    return sendSuccess(res, members);
  },

  addMember: async (req, res) => {
    const result = await groupService.addGroupMember(
      req.user.uid,
      req.params.groupId,
      req.body,
    );
    getRealtimeEmitter()?.toUser(req.body.newMemberUid, 'groups_updated', {
      groupId: req.params.groupId,
    });
    return sendSuccess(res, result);
  },

  getKey: async (req, res) => {
    const key = await groupService.getGroupKey(req.user.uid, req.params.groupId);
    return sendSuccess(res, key);
  },

  getMessages: async (req, res) => {
    const { limit, before } = req.query;
    const messages = await groupService.getGroupMessages(req.user.uid, req.params.groupId, {
      limit,
      before,
    });
    const nextCursor = messages.length === limit ? messages[0].timestamp : null;
    return sendSuccess(res, messages, { meta: { limit, nextCursor } });
  },

  clearMessages: async (req, res) => {
    await groupService.clearGroupMessages(req.user.uid, req.params.groupId);
    return sendSuccess(res, { cleared: true });
  },

  deleteMessage: async (req, res) => {
    const { groupId, messageId, type } = req.params;
    const result = await groupService.deleteGroupMessage(req.user.uid, groupId, messageId, type);

    if (result.deletedGlobally) {
      getRealtimeEmitter()?.toGroup(groupId, 'message_deleted', {
        chatId: groupId,
        groupId,
        messageId,
      });
    }
    return sendSuccess(res, result);
  },
});

module.exports = { createGroupController };
