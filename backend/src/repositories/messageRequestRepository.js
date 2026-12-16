const { ServiceUnavailableError } = require('../domain/errors');
const { buildDirectChatId } = require('../domain/chatId');

/**
 * Firestore repository for private-account message requests (`messageRequests/{pairId}`).
 */
const createMessageRequestRepository = ({ getFirestore }) => {
  const requireDb = () => {
    const db = getFirestore();
    if (!db) throw new ServiceUnavailableError('Database service is not configured');
    return db;
  };

  return {
    buildPairId: (uidA, uidB) => buildDirectChatId(uidA, uidB),

    findByPairId: async (pairId) => {
      const doc = await requireDb().collection('messageRequests').doc(pairId).get();
      return doc.exists ? { id: doc.id, ...doc.data() } : null;
    },

    findByUsers: async (uidA, uidB) => {
      const pairId = buildDirectChatId(uidA, uidB);
      const doc = await requireDb().collection('messageRequests').doc(pairId).get();
      return doc.exists ? { id: doc.id, ...doc.data() } : null;
    },

    upsert: async (pairId, data) => {
      await requireDb().collection('messageRequests').doc(pairId).set(data, { merge: true });
      return { id: pairId, ...data };
    },

    update: async (pairId, updates) => {
      await requireDb().collection('messageRequests').doc(pairId).update(updates);
    },

    listIncoming: async (recipientUid, { status = 'all', limit = 30 } = {}) => {
      let query = requireDb()
        .collection('messageRequests')
        .where('recipientUid', '==', recipientUid);
      if (status !== 'all') {
        query = query.where('status', '==', status);
      }
      const snap = await query.limit(limit).get();
      return snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    },

    listOutgoing: async (senderUid, { status = 'all', limit = 30 } = {}) => {
      let query = requireDb().collection('messageRequests').where('senderUid', '==', senderUid);
      if (status !== 'all') {
        query = query.where('status', '==', status);
      }
      const snap = await query.limit(limit).get();
      return snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    },
  };
};

module.exports = { createMessageRequestRepository };
