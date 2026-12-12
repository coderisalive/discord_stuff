const { ServiceUnavailableError } = require('../domain/errors');

/**
 * Firestore repository for 1:1 direct chats and messages.
 */
const createChatRepository = ({ getFirestore, admin }) => {
  const requireDb = () => {
    const db = getFirestore();
    if (!db) throw new ServiceUnavailableError('Database service is not configured');
    return db;
  };

  return {
    findMessageByClientId: async (chatId, clientMessageId) => {
      if (!clientMessageId) return null;
      const snap = await requireDb()
        .collection('chats')
        .doc(chatId)
        .collection('messages')
        .where('clientMessageId', '==', clientMessageId)
        .limit(1)
        .get();
      if (snap.empty) return null;
      const doc = snap.docs[0];
      return { id: doc.id, ...doc.data() };
    },

    createMessageAndSyncContacts: async ({
      chatId,
      messagePayload,
      senderUid,
      senderProfile,
      targetUid,
      targetProfile,
      lastMessagePreview,
    }) => {
      const db = requireDb();
      const msgRef = db.collection('chats').doc(chatId).collection('messages').doc();
      const batch = db.batch();

      batch.set(msgRef, messagePayload);

      const recipientContactRef = db
        .collection('users')
        .doc(targetUid)
        .collection('contacts')
        .doc(senderUid);
      batch.set(
        recipientContactRef,
        {
          uid: senderUid,
          firebaseUID: senderUid,
          name: senderProfile.name,
          email: senderProfile.email || '',
          avatar: senderProfile.avatar || '',
          lastMessage: lastMessagePreview,
          lastMessageTime: messagePayload.timestamp,
          unread: admin.firestore.FieldValue.increment(1),
        },
        { merge: true },
      );

      const senderContactRef = db
        .collection('users')
        .doc(senderUid)
        .collection('contacts')
        .doc(targetUid);
      batch.set(
        senderContactRef,
        {
          uid: targetUid,
          firebaseUID: targetUid,
          email: targetProfile.email || '',
          name: targetProfile.name,
          avatar: targetProfile.avatar || '',
          lastMessage: lastMessagePreview,
          lastMessageTime: messagePayload.timestamp,
          unread: 0,
        },
        { merge: true },
      );

      await batch.commit();
      return { id: msgRef.id, ...messagePayload };
    },

    createSystemMessage: async (chatId, messagePayload) => {
      const ref = await requireDb()
        .collection('chats')
        .doc(chatId)
        .collection('messages')
        .add(messagePayload);
      return { id: ref.id, ...messagePayload };
    },

    listMessages: async (chatId, { limit = 50, before = null, clearedAt = 0 } = {}) => {
      let query = requireDb()
        .collection('chats')
        .doc(chatId)
        .collection('messages')
        .orderBy('timestamp', 'desc');

      if (before) {
        query = query.where('timestamp', '<', before);
      }
      if (clearedAt > 0) {
        query = query.where('timestamp', '>=', clearedAt);
      }

      const snap = await query.limit(limit).get();
      return snap.docs.map((doc) => ({ id: doc.id, ...doc.data() })).reverse();
    },

    getMessageById: async (chatId, messageId) => {
      const doc = await requireDb()
        .collection('chats')
        .doc(chatId)
        .collection('messages')
        .doc(messageId)
        .get();
      return doc.exists ? { id: doc.id, ...doc.data(), ref: doc.ref } : null;
    },

    deleteMessage: async (chatId, messageId) => {
      await requireDb()
        .collection('chats')
        .doc(chatId)
        .collection('messages')
        .doc(messageId)
        .delete();
    },

    markMessagesRead: async (chatId, senderUid) => {
      const db = requireDb();
      const snap = await db
        .collection('chats')
        .doc(chatId)
        .collection('messages')
        .where('senderId', '==', senderUid)
        .where('seen', '==', false)
        .get();

      if (snap.empty) return 0;

      const batch = db.batch();
      snap.docs.forEach((doc) => batch.update(doc.ref, { seen: true }));
      await batch.commit();
      return snap.size;
    },

    markMessageOpened: async (chatId, messageId, updates) => {
      await requireDb()
        .collection('chats')
        .doc(chatId)
        .collection('messages')
        .doc(messageId)
        .update(updates);
    },
  };
};

module.exports = { createChatRepository };
