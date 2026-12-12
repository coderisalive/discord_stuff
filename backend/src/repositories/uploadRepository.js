const { ServiceUnavailableError } = require('../domain/errors');

/**
 * Firestore repository for temporary upload tracking (48h TTL cleanup).
 */
const createUploadRepository = ({ getFirestore }) => {
  const requireDb = () => {
    const db = getFirestore();
    if (!db) throw new ServiceUnavailableError('Database service is not configured');
    return db;
  };

  return {
    trackUpload: async ({ fileId, fileUrl, uploaderUid, mimeType, sizeBytes, createdAt }) => {
      const ref = await requireDb().collection('uploads').add({
        fileId,
        fileUrl,
        uploaderUid,
        mimeType,
        sizeBytes,
        createdAt,
      });
      return ref.id;
    },

    findExpiredUploads: async (thresholdMs, limit = 100) => {
      const snap = await requireDb()
        .collection('uploads')
        .where('createdAt', '<', thresholdMs)
        .limit(limit)
        .get();
      return snap.docs.map((doc) => ({ id: doc.id, ref: doc.ref, ...doc.data() }));
    },

    deleteUploadRecord: async (docId) => {
      await requireDb().collection('uploads').doc(docId).delete();
    },
  };
};

module.exports = { createUploadRepository };
