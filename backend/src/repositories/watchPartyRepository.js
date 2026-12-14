const { ServiceUnavailableError } = require('../domain/errors');

const createWatchPartyRepository = ({ getFirestore }) => {
  const requireDb = () => {
    const db = getFirestore();
    if (!db) throw new ServiceUnavailableError('Database service is not configured');
    return db;
  };

  return {
    createRoom: async (room, hostParticipant) => {
      const db = requireDb();
      const batch = db.batch();
      const roomRef = db.collection('movieRooms').doc(room.roomId);
      batch.set(roomRef, room);
      batch.set(roomRef.collection('participants').doc(hostParticipant.userId), hostParticipant);
      await batch.commit();
      return room;
    },

    findRoomById: async (roomId) => {
      const doc = await requireDb().collection('movieRooms').doc(roomId).get();
      return doc.exists ? { roomId: doc.id, ...doc.data() } : null;
    },

    findRoomByCode: async (roomCode) => {
      const snap = await requireDb()
        .collection('movieRooms')
        .where('roomCode', '==', roomCode)
        .limit(1)
        .get();
      if (snap.empty) return null;
      const doc = snap.docs[0];
      return { roomId: doc.id, ...doc.data() };
    },

    updateRoom: async (roomId, updates) => {
      await requireDb().collection('movieRooms').doc(roomId).update(updates);
    },

    upsertParticipant: async (roomId, userId, data) => {
      await requireDb()
        .collection('movieRooms')
        .doc(roomId)
        .collection('participants')
        .doc(userId)
        .set(data, { merge: true });
    },

    listParticipants: async (roomId) => {
      const snap = await requireDb()
        .collection('movieRooms')
        .doc(roomId)
        .collection('participants')
        .get();
      return snap.docs.map((doc) => ({ userId: doc.id, ...doc.data() }));
    },

    removeParticipant: async (roomId, userId) => {
      await requireDb()
        .collection('movieRooms')
        .doc(roomId)
        .collection('participants')
        .doc(userId)
        .delete();
    },

    findExpiredRooms: async (now = Date.now(), limit = 100) => {
      const snap = await requireDb()
        .collection('movieRooms')
        .where('expiresAt', '<', now)
        .limit(limit)
        .get();
      return snap.docs.map((doc) => ({ roomId: doc.id, ...doc.data() }));
    },
  };
};

module.exports = { createWatchPartyRepository };
