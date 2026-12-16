const { sendSuccess } = require('../response');

const createMessageRequestController = ({ messageRequestService, getRealtimeEmitter }) => ({
  startDirectConversation: async (req, res) => {
    const result = await messageRequestService.startDirectConversation(req.user.uid, req.body);
    const emitter = getRealtimeEmitter?.();
    if (emitter && result?.contact?.uid) {
      emitter.toUser(result.contact.uid, 'contacts_updated');
    }
    return sendSuccess(res, result, { statusCode: result.reused ? 200 : 201 });
  },

  listRequests: async (req, res) => {
    const rows = await messageRequestService.listRequests(req.user.uid, req.query);
    return sendSuccess(res, rows);
  },

  sendRequest: async (req, res) => {
    const record = await messageRequestService.sendRequest(req.user.uid, req.body);
    const emitter = getRealtimeEmitter?.();
    if (emitter && record?.recipientUid) {
      emitter.toUser(record.recipientUid, 'message_request_received', {
        id: record.id,
        status: record.status,
        introMessage: record.introMessage,
        createdAt: record.createdAt,
        peer: record.senderSnapshot,
      });
    }
    return sendSuccess(
      res,
      {
        id: record.id,
        direction: 'outgoing',
        status: record.status,
        introMessage: record.introMessage,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
        peer: record.recipientSnapshot,
      },
      { statusCode: 201 },
    );
  },

  respondToRequest: async (req, res) => {
    const updated = await messageRequestService.respondToRequest(
      req.user.uid,
      req.params.requestId,
      req.body.action,
    );
    const emitter = getRealtimeEmitter?.();
    if (emitter) {
      emitter.toUser(updated.senderUid, 'message_request_updated', {
        id: updated.id,
        status: updated.status,
        chatId: updated.chatId || null,
        peer: updated.recipientSnapshot,
      });
      if (updated.status === 'accepted') {
        emitter.toUser(updated.senderUid, 'contacts_updated');
        emitter.toUser(updated.recipientUid, 'contacts_updated');
      }
    }
    return sendSuccess(res, {
      id: updated.id,
      status: updated.status,
      respondedAt: updated.respondedAt,
      chatId: updated.chatId || null,
    });
  },
});

module.exports = { createMessageRequestController };
