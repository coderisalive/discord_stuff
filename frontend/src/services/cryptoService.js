import {
  generateIdentityKeys,
  deriveSharedSecrets,
  generateGroupKey,
  exportSymmetricKey,
  importSymmetricKey,
  encryptMessage,
  decryptMessage,
  backupPrivateKey,
  recoverPrivateKey,
  hasPrivateKey,
} from '../utils/crypto';
import { firestore } from '../config/firebaseConfig';
import { doc, getDoc } from 'firebase/firestore';
import { groupApi } from '../services/api';

/**
 * Coordinates E2EE key generation, per-session shared secret caching,
 * group key wrapping/unwrapping, and recovery flows.
 */
export const createKeyManager = () => {
  const sharedKeys = new Map();
  const groupKeys = new Map();

  return {
    clearCaches: () => {
      sharedKeys.clear();
      groupKeys.clear();
    },

    hasIdentityKey: (uid) => hasPrivateKey(uid),

    initializeIdentity: async (uid, passphrase) => {
      const publicKey = await generateIdentityKeys(uid);
      const encryptedPrivateKey = await backupPrivateKey(passphrase, uid);
      return { publicKey, encryptedPrivateKey };
    },

    recoverIdentity: async (backupBlob, passphrase, uid) => {
      await recoverPrivateKey(backupBlob, passphrase, uid);
    },

    getSharedKeyForUser: async (recipientUid, currentUid) => {
      const cacheKey = `${currentUid}:${recipientUid}`;
      if (sharedKeys.has(cacheKey)) return sharedKeys.get(cacheKey);

      try {
        const recipientDoc = await getDoc(doc(firestore, 'users', recipientUid));
        if (!recipientDoc.exists()) return null;
        const recipientPublicKey = recipientDoc.data().publicKey;
        if (!recipientPublicKey) return null;

        const keyBundle = await deriveSharedSecrets(recipientPublicKey, currentUid);
        sharedKeys.set(cacheKey, keyBundle);
        return keyBundle;
      } catch {
        return null;
      }
    },

    getGroupKey: async (groupId, currentUid) => {
      const cacheKey = `${currentUid}:${groupId}`;
      if (groupKeys.has(cacheKey)) return groupKeys.get(cacheKey);

      try {
        const { wrappedKey, iv, wrapperPublicKey } = await groupApi.getKey(groupId);
        if (!wrappedKey || !iv || !wrapperPublicKey) return null;

        const wrapperSecrets = await deriveSharedSecrets(wrapperPublicKey, currentUid);
        const unwrappedBase64 = await decryptMessage({ ciphertext: wrappedKey, iv }, wrapperSecrets);
        const groupKey = await importSymmetricKey(unwrappedBase64);

        groupKeys.set(cacheKey, groupKey);
        return groupKey;
      } catch {
        return null;
      }
    },

    cacheGroupKey: (groupId, currentUid, groupKey) => {
      groupKeys.set(`${currentUid}:${groupId}`, groupKey);
    },

    createWrappedGroupKeys: async (memberUids, currentUid) => {
      const groupKey = await generateGroupKey();
      const groupKeyBase64 = await exportSymmetricKey(groupKey);
      const keyMap = {};

      for (const memberUid of memberUids) {
        try {
          const recipientDoc = await getDoc(doc(firestore, 'users', memberUid));
          const pubKey = recipientDoc.exists() ? recipientDoc.data().publicKey : null;
          if (!pubKey) continue;
          const shared = await deriveSharedSecrets(pubKey, currentUid);
          const wrapped = await encryptMessage(groupKeyBase64, shared);
          keyMap[memberUid] = { wrappedKey: wrapped.ciphertext, iv: wrapped.iv };
        } catch {
          // Member may not have E2EE initialized yet; skip gracefully
        }
      }

      return { groupKey, keyMap };
    },

    wrapGroupKeyForMember: async (groupId, newMemberUid, currentUid) => {
      try {
        const cacheKey = `${currentUid}:${groupId}`;
        let groupKey = groupKeys.get(cacheKey);
        if (!groupKey) {
          const { wrappedKey, iv, wrapperPublicKey } = await groupApi.getKey(groupId);
          if (!wrappedKey || !iv || !wrapperPublicKey) return null;
          const wrapperSecrets = await deriveSharedSecrets(wrapperPublicKey, currentUid);
          const unwrappedBase64 = await decryptMessage({ ciphertext: wrappedKey, iv }, wrapperSecrets);
          groupKey = await importSymmetricKey(unwrappedBase64);
          groupKeys.set(cacheKey, groupKey);
        }

        const recipientDoc = await getDoc(doc(firestore, 'users', newMemberUid));
        const pubKey = recipientDoc.exists() ? recipientDoc.data().publicKey : null;
        if (!pubKey) return null;

        const shared = await deriveSharedSecrets(pubKey, currentUid);
        const groupKeyBase64 = await exportSymmetricKey(groupKey);
        const wrapped = await encryptMessage(groupKeyBase64, shared);
        return { wrappedKey: wrapped.ciphertext, iv: wrapped.iv };
      } catch {
        return null;
      }
    },
  };
};
