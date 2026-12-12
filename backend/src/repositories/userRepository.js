const { ServiceUnavailableError } = require('../domain/errors');

/**
 * Firestore repository for user profiles, contacts, and per-user chat metadata.
 */
const createUserRepository = ({ getFirestore }) => {
  const requireDb = () => {
    const db = getFirestore();
    if (!db) throw new ServiceUnavailableError('Database service is not configured');
    return db;
  };

  return {
    findByUid: async (uid) => {
      const doc = await requireDb().collection('users').doc(uid).get();
      return doc.exists ? { uid: doc.id, ...doc.data() } : null;
    },

    findByUids: async (uids) => {
      const unique = [...new Set((uids || []).filter(Boolean))];
      if (unique.length === 0) return new Map();

      const db = requireDb();
      const refs = unique.map((uid) => db.collection('users').doc(uid));
      const docs = typeof db.getAll === 'function'
        ? await db.getAll(...refs)
        : await Promise.all(refs.map((r) => r.get()));

      const result = new Map();
      docs.forEach((doc) => {
        if (doc.exists) {
          result.set(doc.id, { uid: doc.id, ...doc.data() });
        }
      });
      return result;
    },

    findByChatId: async (chatId) => {
      const snap = await requireDb()
        .collection('users')
        .where('chatId', '==', chatId)
        .limit(1)
        .get();
      if (snap.empty) return null;
      const doc = snap.docs[0];
      return { uid: doc.id, ...doc.data() };
    },

    chatIdExists: async (chatId) => {
      const snap = await requireDb()
        .collection('users')
        .where('chatId', '==', chatId)
        .limit(1)
        .get();
      return !snap.empty;
    },

    create: async (uid, data) => {
      await requireDb().collection('users').doc(uid).set(data);
      return { uid, ...data };
    },

    update: async (uid, updates) => {
      await requireDb().collection('users').doc(uid).update(updates);
    },

    listContacts: async (uid) => {
      const snap = await requireDb().collection('users').doc(uid).collection('contacts').get();
      return snap.docs.map((doc) => ({ uid: doc.id, ...doc.data() }));
    },

    upsertContact: async (uid, contactUid, data) => {
      await requireDb()
        .collection('users')
        .doc(uid)
        .collection('contacts')
        .doc(contactUid)
        .set(data, { merge: true });
    },

    deleteContact: async (uid, contactUid) => {
      await requireDb()
        .collection('users')
        .doc(uid)
        .collection('contacts')
        .doc(contactUid)
        .delete();
    },

    resetContactUnread: async (uid, contactUid) => {
      const ref = requireDb().collection('users').doc(uid).collection('contacts').doc(contactUid);
      const doc = await ref.get();
      if (doc.exists) {
        await ref.update({ unread: 0 });
      }
    },

    getChatMeta: async (uid, chatId) => {
      const doc = await requireDb().collection('users').doc(uid).collection('meta').doc(chatId).get();
      return doc.exists ? doc.data() : {};
    },

    setClearedAt: async (uid, chatId, clearedAt) => {
      await requireDb()
        .collection('users')
        .doc(uid)
        .collection('meta')
        .doc(chatId)
        .set({ clearedAt }, { merge: true });
    },

    markMessageDeletedLocally: async (uid, chatId, messageId) => {
      await requireDb()
        .collection('users')
        .doc(uid)
        .collection('meta')
        .doc(chatId)
        .set({ deletedMessages: { [messageId]: true } }, { merge: true });
    },
  };
};

module.exports = { createUserRepository };
