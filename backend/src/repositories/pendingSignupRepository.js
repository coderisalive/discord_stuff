const {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ServiceUnavailableError,
  ValidationError,
} = require('../domain/errors');

/**
 * Firestore repository for pending OTP-verified signup sessions (`pendingSignups/{sessionId}`).
 */
const createPendingSignupRepository = ({ getFirestore, admin }) => {
  const requireDb = () => {
    const db = getFirestore();
    if (!db) throw new ServiceUnavailableError('Database service is not configured');
    return db;
  };

  const serverTime = () => {
    if (admin?.firestore?.FieldValue?.serverTimestamp) {
      return admin.firestore.FieldValue.serverTimestamp();
    }
    return new Date().toISOString();
  };

  return {
    create: async (sessionId, data) => {
      await requireDb().collection('pendingSignups').doc(sessionId).set(data);
      return { id: sessionId, ...data };
    },

    findById: async (sessionId) => {
      const doc = await requireDb().collection('pendingSignups').doc(sessionId).get();
      return doc.exists ? { id: doc.id, ...doc.data() } : null;
    },

    update: async (sessionId, updates) => {
      await requireDb().collection('pendingSignups').doc(sessionId).update(updates);
    },

    deleteById: async (sessionId) => {
      await requireDb().collection('pendingSignups').doc(sessionId).delete();
    },

    findExpired: async (thresholdMs) => {
      const snap = await requireDb()
        .collection('pendingSignups')
        .where('expiresAt', '<', thresholdMs)
        .limit(100)
        .get();
      return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    },

    /**
     * Executes an atomic read-modify-write on a pending signup session inside a Firestore transaction
     * so concurrent OTP verification requests cannot bypass attempt limits.
     */
    runSessionTransaction: async (sessionId, handler) => {
      const db = requireDb();
      const ref = db.collection('pendingSignups').doc(sessionId);

      if (typeof db.runTransaction === 'function') {
        return db.runTransaction(async (tx) => {
          const snap = await tx.get(ref);
          if (!snap.exists) throw new NotFoundError('Signup session not found or expired');
          const { updates, result, errorToThrow } = await handler({ id: snap.id, ...snap.data() });
          if (updates && Object.keys(updates).length > 0) {
            tx.update(ref, updates);
          }
          if (errorToThrow) throw errorToThrow;
          return result;
        });
      }

      const snap = await ref.get();
      if (!snap.exists) throw new NotFoundError('Signup session not found or expired');
      const { updates, result, errorToThrow } = await handler({ id: snap.id, ...snap.data() });
      if (updates && Object.keys(updates).length > 0) {
        await ref.update(updates);
      }
      if (errorToThrow) throw errorToThrow;
      return result;
    },

    /**
     * Atomically verifies pending session readiness, reserves unique email/phone/ChatID,
     * persists the user profile and search index, and invalidates the pending session.
     */
    completeVerifiedSignupAtomically: async ({
      sessionId,
      uid,
      userData,
      normalizedEmail,
      normalizedPhone,
      normalizedChatId,
      searchIndex,
      nowMs = Date.now(),
    }) => {
      const db = requireDb();
      const pendingRef = db.collection('pendingSignups').doc(sessionId);
      const userRef = db.collection('users').doc(uid);
      const emailResRef = db.collection('emailReservations').doc(normalizedEmail);
      const phoneResRef = db.collection('phoneReservations').doc(normalizedPhone);
      const chatIdResRef = db.collection('chatIdReservations').doc(normalizedChatId);
      const histRef = db.collection('historicalChatIds').doc(normalizedChatId);
      const idxRef = db.collection('userSearchIndexes').doc(uid);

      const applyCommit = async (readFn, writeFn, updateFn) => {
        const [pendingSnap, emailSnap, phoneSnap, chatSnap, histSnap] = await readFn([
          pendingRef,
          emailResRef,
          phoneResRef,
          chatIdResRef,
          histRef,
        ]);

        if (!pendingSnap.exists) {
          throw new NotFoundError('Signup session not found or expired');
        }
        const pending = pendingSnap.data();
        if (pending.completed) {
          throw new ConflictError('Signup has already been completed');
        }
        if (nowMs > pending.expiresAt) {
          throw new ValidationError('Signup verification session expired. Please start again.');
        }
        if (!pending.emailVerified || !pending.phoneVerified) {
          throw new ForbiddenError('Both email and mobile OTPs must be verified before completing signup');
        }
        if (emailSnap.exists) {
          throw new ConflictError('An account with this email already exists');
        }
        if (phoneSnap.exists) {
          throw new ConflictError('An account with this mobile number already exists');
        }
        if (chatSnap.exists || histSnap.exists) {
          throw new ConflictError('Generated ChatID collision, please retry');
        }

        const ts = serverTime();
        writeFn(userRef, userData);
        writeFn(emailResRef, { uid, normalizedEmail, reservedAt: ts });
        writeFn(phoneResRef, { uid, normalizedPhone, reservedAt: ts });
        writeFn(chatIdResRef, {
          uid,
          chatId: userData.chatId,
          normalizedChatId,
          reservedAt: ts,
        });
        if (searchIndex) writeFn(idxRef, searchIndex);

        updateFn(pendingRef, {
          completed: true,
          completedUid: uid,
          completedAt: nowMs,
          emailOtpHash: null,
          smsOtpHash: null,
        });
      };

      if (typeof db.runTransaction === 'function') {
        await db.runTransaction(async (tx) =>
          applyCommit(
            (refs) => Promise.all(refs.map((r) => tx.get(r))),
            (ref, val) => tx.set(ref, val),
            (ref, val) => tx.update(ref, val),
          ),
        );
      } else {
        await applyCommit(
          (refs) => Promise.all(refs.map((r) => r.get())),
          (ref, val) => ref.set(val),
          (ref, val) => ref.update(val),
        );
      }

      return { uid, ...userData };
    },
  };
};

module.exports = { createPendingSignupRepository };
