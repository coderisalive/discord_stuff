const { ServiceUnavailableError } = require('../domain/errors');

/**
 * Firestore repository for user block relationships (`blockedUsers/{blockerUid}_${blockedUid}`).
 */
const createBlockedUserRepository = ({ getFirestore }) => {
  const requireDb = () => {
    const db = getFirestore();
    if (!db) throw new ServiceUnavailableError('Database service is not configured');
    return db;
  };

  const docId = (blockerUid, blockedUid) => `${blockerUid}_${blockedUid}`;

  return {
    block: async ({ blockerUid, blockedUid, blockedSnapshot = {} }) => {
      const id = docId(blockerUid, blockedUid);
      const record = {
        id,
        blockerUid,
        blockedUid,
        blockedName: blockedSnapshot.name || 'User',
        blockedChatId: blockedSnapshot.chatId || null,
        blockedAvatar: blockedSnapshot.avatar || '',
        createdAt: Date.now(),
      };
      await requireDb().collection('blockedUsers').doc(id).set(record);
      return record;
    },

    unblock: async ({ blockerUid, blockedUid }) => {
      await requireDb().collection('blockedUsers').doc(docId(blockerUid, blockedUid)).delete();
    },

    isBlockedBetween: async (uidA, uidB) => {
      if (!uidA || !uidB || uidA === uidB) {
        return { blocked: false, blockedByA: false, blockedByB: false };
      }
      const db = requireDb();
      const [docAB, docBA] = await Promise.all([
        db.collection('blockedUsers').doc(docId(uidA, uidB)).get(),
        db.collection('blockedUsers').doc(docId(uidB, uidA)).get(),
      ]);
      const blockedByA = docAB.exists;
      const blockedByB = docBA.exists;
      return {
        blocked: blockedByA || blockedByB,
        blockedByA,
        blockedByB,
      };
    },

    listBlockedByUser: async (blockerUid) => {
      const snap = await requireDb()
        .collection('blockedUsers')
        .where('blockerUid', '==', blockerUid)
        .get();
      return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    },
  };
};

module.exports = { createBlockedUserRepository };
