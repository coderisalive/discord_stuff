const { sendSuccess } = require('../response');

const createChatController = ({ chatService, getRealtimeEmitter }) => ({
  getMessages: async (req, res) => {
    const { limit, before } = req.query;
    const messages = await chatService.getMessages(req.user.uid, req.params.chatId, {
      limit,
      before,
    });
    const nextCursor = messages.length === limit ? messages[0].timestamp : null;
    return sendSuccess(res, messages, { meta: { limit, nextCursor } });
  },

  clearChat: async (req, res) => {
    await chatService.clearChat(req.user.uid, req.params.chatId);
    return sendSuccess(res, { cleared: true });
  },

  deleteMessage: async (req, res) => {
    const { chatId, messageId, type } = req.params;
    const result = await chatService.deleteMessage(req.user.uid, chatId, messageId, type);

    if (result.deletedGlobally) {
      getRealtimeEmitter()?.toChat(chatId, 'message_deleted', { chatId, messageId });
    }
    return sendSuccess(res, result);
  },

  resetUnread: async (req, res) => {
    await chatService.resetUnread(req.user.uid, req.body.contactId);
    return sendSuccess(res, { reset: true });
  },
});

module.exports = { createChatController };
