const {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ServiceUnavailableError,
} = require('../domain/errors');
const { normalizeChatId } = require('../domain/chatId');

/**
 * Firestore repository for user profiles, atomic ChatID reservations, search indexes, contacts, and metadata.
 */
const createUserRepository = ({ getFirestore, admin }) => {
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

  const isNormalizedChatIdTakenInDb = async (db, normalized) => {
    const [resDoc, histDoc] = await Promise.all([
      db.collection('chatIdReservations').doc(normalized).get(),
      db.collection('historicalChatIds').doc(normalized).get(),
    ]);
    if (resDoc.exists || histDoc.exists) return true;

    const [normSnap, exactSnap] = await Promise.all([
      db.collection('users').where('normalizedChatId', '==', normalized).limit(1).get(),
      db.collection('users').where('chatId', '==', normalized).limit(1).get(),
    ]);
    return !normSnap.empty || !exactSnap.empty;
  };

  return {
    findByUid: async (uid) => {
      const doc = await requireDb().collection('users').doc(uid).get();
      return doc.exists ? { uid: doc.id, ...doc.data() } : null;
    },

    findByEmail: async (normalizedEmail) => {
      if (!normalizedEmail) return null;
      const db = requireDb();
      const resDoc = await db.collection('emailReservations').doc(normalizedEmail).get();
      if (resDoc.exists && resDoc.data()?.uid) {
        const userDoc = await db.collection('users').doc(resDoc.data().uid).get();
        if (userDoc.exists) return { uid: userDoc.id, ...userDoc.data() };
      }
      const normSnap = await db
        .collection('users')
        .where('normalizedEmail', '==', normalizedEmail)
        .limit(1)
        .get();
      if (!normSnap.empty) {
        const doc = normSnap.docs[0];
        return { uid: doc.id, ...doc.data() };
      }
      const snap = await db.collection('users').where('email', '==', normalizedEmail).limit(1).get();
      if (snap.empty) return null;
      const doc = snap.docs[0];
      return { uid: doc.id, ...doc.data() };
    },

    findByPhone: async (normalizedPhone) => {
      if (!normalizedPhone) return null;
      const db = requireDb();
      const resDoc = await db.collection('phoneReservations').doc(normalizedPhone).get();
      if (resDoc.exists && resDoc.data()?.uid) {
        const userDoc = await db.collection('users').doc(resDoc.data().uid).get();
        if (userDoc.exists) return { uid: userDoc.id, ...userDoc.data() };
      }
      const normSnap = await db
        .collection('users')
        .where('normalizedPhone', '==', normalizedPhone)
        .limit(1)
        .get();
      if (!normSnap.empty) {
        const doc = normSnap.docs[0];
        return { uid: doc.id, ...doc.data() };
      }
      const snap = await db
        .collection('users')
        .where('mobileNumber', '==', normalizedPhone)
        .limit(1)
        .get();
      if (snap.empty) return null;
      const doc = snap.docs[0];
      return { uid: doc.id, ...doc.data() };
    },

    findByUids: async (uids) => {
      const unique = [...new Set((uids || []).filter(Boolean))];
      if (unique.length === 0) return new Map();

      const db = requireDb();
      const refs = unique.map((uid) => db.collection('users').doc(uid));
      const docs =
        typeof db.getAll === 'function'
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
      const normalized = normalizeChatId(chatId);
      if (!normalized) return null;
      const db = requireDb();

      const reservation = await db.collection('chatIdReservations').doc(normalized).get();
      if (reservation.exists && reservation.data()?.uid) {
        const userDoc = await db.collection('users').doc(reservation.data().uid).get();
        if (userDoc.exists) return { uid: userDoc.id, ...userDoc.data() };
      }

      const normSnap = await db
        .collection('users')
        .where('normalizedChatId', '==', normalized)
        .limit(1)
        .get();
      if (!normSnap.empty) {
        const doc = normSnap.docs[0];
        return { uid: doc.id, ...doc.data() };
      }

      const snap = await db.collection('users').where('chatId', '==', normalized).limit(1).get();
      if (snap.empty) return null;
      const doc = snap.docs[0];
      return { uid: doc.id, ...doc.data() };
    },

    chatIdExists: async (chatId) => {
      const normalized = normalizeChatId(chatId);
      if (!normalized) return false;
      return isNormalizedChatIdTakenInDb(requireDb(), normalized);
    },

    isChatIdReservedOrHistorical: async (normalizedChatId) => {
      const normalized = normalizeChatId(normalizedChatId);
      if (!normalized) return true;
      return isNormalizedChatIdTakenInDb(requireDb(), normalized);
    },

    create: async (uid, data) => {
      await requireDb().collection('users').doc(uid).set(data);
      return { uid, ...data };
    },

    createWithChatId: async ({ uid, userData, normalizedChatId, searchIndex }) => {
      const db = requireDb();
      const userRef = db.collection('users').doc(uid);
      const resRef = db.collection('chatIdReservations').doc(normalizedChatId);
      const histRef = db.collection('historicalChatIds').doc(normalizedChatId);
      const idxRef = db.collection('userSearchIndexes').doc(uid);

      if (typeof db.runTransaction === 'function') {
        await db.runTransaction(async (tx) => {
          const [existingUser, existingRes, existingHist] = await Promise.all([
            tx.get(userRef),
            tx.get(resRef),
            tx.get(histRef),
          ]);
          if (existingUser.exists) {
            throw new ConflictError('User already exists');
          }
          if (existingRes.exists || existingHist.exists) {
            throw new ConflictError('Generated ChatID collision, please retry');
          }
          tx.set(userRef, userData);
          tx.set(resRef, {
            uid,
            chatId: userData.chatId,
            normalizedChatId,
            reservedAt: serverTime(),
          });
          if (searchIndex) {
            tx.set(idxRef, searchIndex);
          }
        });
      } else {
        const taken = await isNormalizedChatIdTakenInDb(db, normalizedChatId);
        if (taken) throw new ConflictError('Generated ChatID collision, please retry');
        await userRef.set(userData);
        await resRef.set({ uid, chatId: userData.chatId, normalizedChatId, reservedAt: serverTime() });
        if (searchIndex) await idxRef.set(searchIndex);
      }

      return { uid, ...userData };
    },

    reserveChatIdIfMissing: async ({ uid, chatId, normalizedChatId }) => {
      const db = requireDb();
      const resRef = db.collection('chatIdReservations').doc(normalizedChatId);
      const histRef = db.collection('historicalChatIds').doc(normalizedChatId);

      if (typeof db.runTransaction === 'function') {
        await db.runTransaction(async (tx) => {
          const [resDoc, histDoc] = await Promise.all([tx.get(resRef), tx.get(histRef)]);
          if (histDoc.exists) {
            throw new ConflictError('ChatID is historically reserved');
          }
          if (resDoc.exists && resDoc.data()?.uid !== uid) {
            throw new ConflictError('ChatID is already reserved by another user');
          }
          if (!resDoc.exists) {
            tx.set(resRef, { uid, chatId, normalizedChatId, reservedAt: serverTime() });
          }
        });
      } else {
        const doc = await resRef.get();
        if (doc.exists && doc.data()?.uid !== uid) {
          throw new ConflictError('ChatID is already reserved by another user');
        }
        if (!doc.exists) {
          await resRef.set({ uid, chatId, normalizedChatId, reservedAt: serverTime() });
        }
      }
    },

    changeChatIdAtomically: async ({ uid, newChatId, newNormalizedChatId, buildSearchIndex }) => {
      const db = requireDb();
      const userRef = db.collection('users').doc(uid);
      const newResRef = db.collection('chatIdReservations').doc(newNormalizedChatId);
      const newHistRef = db.collection('historicalChatIds').doc(newNormalizedChatId);
      const idxRef = db.collection('userSearchIndexes').doc(uid);

      const applyUpdate = async (userSnap, checkResFn, getRefFn, setFn, updateFn, deleteFn) => {
        if (!userSnap.exists) throw new NotFoundError('User not found');
        const userData = userSnap.data();

        if (userData.chatIdChanged === true) {
          throw new ForbiddenError('Your one-time ChatID change has been used.');
        }

        const oldNormalized = normalizeChatId(userData.normalizedChatId || userData.chatId);
        if (oldNormalized === newNormalizedChatId) {
          throw new ConflictError('New ChatID must differ from your current ChatID');
        }

        const [newResSnap, newHistSnap] = await checkResFn(newResRef, newHistRef);
        if (newResSnap.exists || newHistSnap.exists) {
          throw new ConflictError('This ChatID is already taken or unavailable');
        }

        const nowIso = new Date().toISOString();
        const ts = serverTime();

        if (oldNormalized) {
          const oldResRef = getRefFn('chatIdReservations', oldNormalized);
          const oldHistRef = getRefFn('historicalChatIds', oldNormalized);
          deleteFn(oldResRef);
          setFn(oldHistRef, {
            previousOwnerUid: uid,
            chatId: userData.chatId || oldNormalized,
            normalizedChatId: oldNormalized,
            retiredAt: ts,
          });
        }

        setFn(newResRef, {
          uid,
          chatId: newChatId,
          normalizedChatId: newNormalizedChatId,
          reservedAt: ts,
        });

        const updatedFields = {
          chatId: newChatId,
          normalizedChatId: newNormalizedChatId,
          chatIdChanged: true,
          chatIdChangedAt: ts,
          updatedAt: nowIso,
        };
        updateFn(userRef, updatedFields);

        const nextUser = { uid, ...userData, ...updatedFields, chatIdChangedAt: nowIso };
        if (typeof buildSearchIndex === 'function') {
          setFn(idxRef, buildSearchIndex(nextUser));
        }
        return nextUser;
      };

      if (typeof db.runTransaction === 'function') {
        return db.runTransaction(async (tx) => {
          const userSnap = await tx.get(userRef);
          return applyUpdate(
            userSnap,
            (rRef, hRef) => Promise.all([tx.get(rRef), tx.get(hRef)]),
            (col, id) => db.collection(col).doc(id),
            (ref, val) => tx.set(ref, val),
            (ref, val) => tx.update(ref, val),
            (ref) => tx.delete(ref),
          );
        });
      }

      const userSnap = await userRef.get();
      return applyUpdate(
        userSnap,
        (rRef, hRef) => Promise.all([rRef.get(), hRef.get()]),
        (col, id) => db.collection(col).doc(id),
        (ref, val) => ref.set(val),
        (ref, val) => ref.update(val),
        (ref) => ref.delete(),
      );
    },

    update: async (uid, updates) => {
      await requireDb().collection('users').doc(uid).update(updates);
    },

    upsertSearchIndex: async (uid, indexData) => {
      await requireDb().collection('userSearchIndexes').doc(uid).set(indexData);
    },

    findSearchIndexByChatId: async (normalizedChatId) => {
      const db = requireDb();
      const snap = await db
        .collection('userSearchIndexes')
        .where('normalizedChatId', '==', normalizeChatId(normalizedChatId))
        .limit(1)
        .get();
      if (!snap.empty) {
        const doc = snap.docs[0];
        return { uid: doc.id, ...doc.data() };
      }
      return null;
    },

    searchPublicIndexesByNameToken: async (token, { limit = 15 } = {}) => {
      const db = requireDb();
      try {
        const snap = await db
          .collection('userSearchIndexes')
          .where('accountVisibility', '==', 'public')
          .where('nameTokens', 'array-contains', token)
          .limit(limit)
          .get();
        return snap.docs.map((d) => ({ uid: d.id, ...d.data() }));
      } catch (err) {
        if (err?.code === 9 || /index/i.test(String(err?.message || ''))) {
          // Single-field fallback if composite index is still building in Firestore
          const fallbackSnap = await db
            .collection('userSearchIndexes')
            .where('nameTokens', 'array-contains', token)
            .limit(limit)
            .get();
          return fallbackSnap.docs
            .map((d) => ({ uid: d.id, ...d.data() }))
            .filter((d) => d.accountVisibility !== 'private');
        }
        throw err;
      }
    },

    searchPublicIndexesByEmailHash: async (emailHash) => {
      if (!emailHash) return [];
      const db = requireDb();
      try {
        const snap = await db
          .collection('userSearchIndexes')
          .where('accountVisibility', '==', 'public')
          .where('emailHash', '==', emailHash)
          .limit(5)
          .get();
        return snap.docs.map((d) => ({ uid: d.id, ...d.data() }));
      } catch (err) {
        if (err?.code === 9 || /index/i.test(String(err?.message || ''))) {
          return [];
        }
        throw err;
      }
    },

    searchPublicIndexesByPhoneHash: async (phoneHash) => {
      if (!phoneHash) return [];
      const db = requireDb();
      try {
        const snap = await db
          .collection('userSearchIndexes')
          .where('accountVisibility', '==', 'public')
          .where('phoneHash', '==', phoneHash)
          .limit(5)
          .get();
        return snap.docs.map((d) => ({ uid: d.id, ...d.data() }));
      } catch (err) {
        if (err?.code === 9 || /index/i.test(String(err?.message || ''))) {
          return [];
        }
        throw err;
      }
    },

    listAllUsers: async () => {
      const snap = await requireDb().collection('users').get();
      return snap.docs.map((doc) => ({ uid: doc.id, ...doc.data() }));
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
