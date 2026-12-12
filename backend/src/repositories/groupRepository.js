const { ServiceUnavailableError } = require('../domain/errors');

/**
 * Firestore repository for groups, group memberships, wrapped E2EE keys, and group messages.
 */
const createGroupRepository = ({ getFirestore, admin }) => {
  const requireDb = () => {
    const db = getFirestore();
    if (!db) throw new ServiceUnavailableError('Database service is not configured');
    return db;
  };

  return {
    createGroup: async ({ groupData, groupSummary, keyMap }) => {
      const db = requireDb();
      const batch = db.batch();

      const groupRef = db.collection('groups').doc(groupData.id);
      batch.set(groupRef, groupData);

      groupData.members.forEach((memberUid) => {
        const memberGroupRef = db
          .collection('users')
          .doc(memberUid)
          .collection('groups')
          .doc(groupData.id);
        batch.set(memberGroupRef, groupSummary);

        if (keyMap && keyMap[memberUid]) {
          const keyRef = groupRef.collection('e2ee_keys').doc(memberUid);
          batch.set(keyRef, {
            wrappedKey: keyMap[memberUid].wrappedKey,
            iv: keyMap[memberUid].iv,
            wrapperUid: groupData.createdBy,
            createdAt: groupData.createdAt,
          });
        }
      });

      await batch.commit();
      return groupData;
    },

    findById: async (groupId) => {
      const doc = await requireDb().collection('groups').doc(groupId).get();
      return doc.exists ? { id: doc.id, ...doc.data() } : null;
    },

    listUserGroups: async (uid) => {
      const snap = await requireDb().collection('users').doc(uid).collection('groups').get();
      return snap.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
    },

    addMember: async ({ groupId, newMemberUid, groupSummary, wrappedKey, wrapperUid }) => {
      const db = requireDb();
      const groupRef = db.collection('groups').doc(groupId);
      const batch = db.batch();

      batch.update(groupRef, {
        members: admin.firestore.FieldValue.arrayUnion(newMemberUid),
      });

      batch.set(
        db.collection('users').doc(newMemberUid).collection('groups').doc(groupId),
        groupSummary,
      );

      if (wrappedKey) {
        batch.set(groupRef.collection('e2ee_keys').doc(newMemberUid), {
          wrappedKey: wrappedKey.wrappedKey,
          iv: wrappedKey.iv,
          wrapperUid,
          createdAt: Date.now(),
        });
      }

      await batch.commit();
    },

    getMemberKey: async (groupId, uid) => {
      const doc = await requireDb()
        .collection('groups')
        .doc(groupId)
        .collection('e2ee_keys')
        .doc(uid)
        .get();
      return doc.exists ? doc.data() : null;
    },

    findMessageByClientId: async (groupId, clientMessageId) => {
      if (!clientMessageId) return null;
      const snap = await requireDb()
        .collection('groups')
        .doc(groupId)
        .collection('messages')
        .where('clientMessageId', '==', clientMessageId)
        .limit(1)
        .get();
      if (snap.empty) return null;
      const doc = snap.docs[0];
      return { id: doc.id, ...doc.data() };
    },

    createMessageAndSyncMembers: async ({
      groupId,
      messageData,
      memberUids,
      lastMessagePreview,
    }) => {
      const db = requireDb();
      const msgRef = db.collection('groups').doc(groupId).collection('messages').doc();
      const batch = db.batch();

      batch.set(msgRef, messageData);

      memberUids.forEach((memberUid) => {
        const memberGroupRef = db
          .collection('users')
          .doc(memberUid)
          .collection('groups')
          .doc(groupId);
        batch.set(
          memberGroupRef,
          {
            lastMessage: lastMessagePreview,
            lastMessageTime: messageData.timestamp,
          },
          { merge: true },
        );
      });

      await batch.commit();
      return { id: msgRef.id, ...messageData };
    },

    listMessages: async (groupId, { limit = 50, before = null, clearedAt = 0 } = {}) => {
      let query = requireDb()
        .collection('groups')
        .doc(groupId)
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

    getMessageById: async (groupId, messageId) => {
      const doc = await requireDb()
        .collection('groups')
        .doc(groupId)
        .collection('messages')
        .doc(messageId)
        .get();
      return doc.exists ? { id: doc.id, ...doc.data(), ref: doc.ref } : null;
    },

    deleteMessage: async (groupId, messageId) => {
      await requireDb()
        .collection('groups')
        .doc(groupId)
        .collection('messages')
        .doc(messageId)
        .delete();
    },

    markMessageOpened: async (groupId, messageId, updates) => {
      await requireDb()
        .collection('groups')
        .doc(groupId)
        .collection('messages')
        .doc(messageId)
        .update(updates);
    },
  };
};

module.exports = { createGroupRepository };
