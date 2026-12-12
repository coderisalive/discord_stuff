/**
 * End-to-End Encryption Utilities using Web Crypto API.
 * Uses ECDH (Curve P-256) for key exchange, HKDF-SHA256 for domain-separated
 * symmetric key derivation, AES-GCM (256-bit) for authenticated encryption,
 * and PBKDF2-SHA256 (100k iterations) for cross-device identity key backup.
 */

const KEY_DB_NAME = 'bitchat-keys';
const KEY_STORE_NAME = 'identity-keys';
const LEGACY_IDENTITY_KEY = 'current-identity';
const HKDF_INFO = new TextEncoder().encode('bitchat-e2ee-v2-aes-gcm');
const HKDF_SALT = new TextEncoder().encode('bitchat-static-ecdh-hkdf-salt-v2');

const getIdentityRecordKey = (uid) => (uid ? `identity:${uid}` : LEGACY_IDENTITY_KEY);

export const uint8ToBase64 = (bytes) => {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
};

export const base64ToUint8 = (base64) => {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
};

const openDB = () =>
  new Promise((resolve, reject) => {
    const request = indexedDB.open(KEY_DB_NAME, 1);
    request.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(KEY_STORE_NAME)) {
        db.createObjectStore(KEY_STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

const storePrivateKey = async (privateKey, uid) => {
  const db = await openDB();
  const tx = db.transaction(KEY_STORE_NAME, 'readwrite');
  const store = tx.objectStore(KEY_STORE_NAME);
  store.put(privateKey, getIdentityRecordKey(uid));
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
};

const readKeyByRecordName = async (recordKey) => {
  const db = await openDB();
  const tx = db.transaction(KEY_STORE_NAME, 'readonly');
  const store = tx.objectStore(KEY_STORE_NAME);
  const request = store.get(recordKey);
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error);
  });
};

const getPrivateKey = async (uid) => {
  if (uid) {
    const scoped = await readKeyByRecordName(getIdentityRecordKey(uid));
    if (scoped) return scoped;
  }
  // Backward-compatible fallback for keys generated prior to per-UID scoping
  const legacy = await readKeyByRecordName(LEGACY_IDENTITY_KEY);
  if (legacy && uid) {
    await storePrivateKey(legacy, uid);
  }
  return legacy;
};

export const hasPrivateKey = async (uid) => {
  const pk = await getPrivateKey(uid);
  return Boolean(pk);
};

export const generateIdentityKeys = async (uid) => {
  const keyPair = await window.crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveKey', 'deriveBits'],
  );

  const publicKeySPKI = await window.crypto.subtle.exportKey('spki', keyPair.publicKey);
  const publicKeyBase64 = uint8ToBase64(new Uint8Array(publicKeySPKI));

  await storePrivateKey(keyPair.privateKey, uid);
  return publicKeyBase64;
};

const importRecipientPublicKey = async (recipientPublicKeyBase64) => {
  const spkiBytes = base64ToUint8(recipientPublicKeyBase64);
  return window.crypto.subtle.importKey(
    'spki',
    spkiBytes,
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    [],
  );
};

/**
 * Derives an HKDF-SHA256 hardened AES-GCM key from ECDH shared bits.
 * Also returns a legacy direct-ECDH AES-GCM key for decrypting pre-v2 messages.
 */
export const deriveSharedSecrets = async (recipientPublicKeyBase64, uid) => {
  const privateKey = await getPrivateKey(uid);
  if (!privateKey) {
    throw new Error('Private identity key not found. Please recover your account.');
  }

  const recipientPublicKey = await importRecipientPublicKey(recipientPublicKeyBase64);

  const sharedBits = await window.crypto.subtle.deriveBits(
    { name: 'ECDH', public: recipientPublicKey },
    privateKey,
    256,
  );

  const hkdfBaseKey = await window.crypto.subtle.importKey(
    'raw',
    sharedBits,
    { name: 'HKDF' },
    false,
    ['deriveKey'],
  );

  const primaryKey = await window.crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: HKDF_SALT,
      info: HKDF_INFO,
    },
    hkdfBaseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );

  const legacyKey = await window.crypto.subtle.deriveKey(
    { name: 'ECDH', public: recipientPublicKey },
    privateKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );

  return { primaryKey, legacyKey };
};

export const deriveSharedSecret = async (recipientPublicKeyBase64, uid) => {
  const { primaryKey } = await deriveSharedSecrets(recipientPublicKeyBase64, uid);
  return primaryKey;
};

export const encryptMessage = async (plaintext, sharedKey) => {
  const activeKey = sharedKey?.primaryKey || sharedKey;
  const iv = window.crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plaintext);

  const ciphertext = await window.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    activeKey,
    encoded,
  );

  return {
    ciphertext: uint8ToBase64(new Uint8Array(ciphertext)),
    iv: uint8ToBase64(iv),
  };
};

const decryptWithSingleKey = async (ciphertext, iv, aesKey) => {
  const decodedCiphertext = base64ToUint8(ciphertext);
  const decodedIv = base64ToUint8(iv);
  const decrypted = await window.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: decodedIv },
    aesKey,
    decodedCiphertext,
  );
  return new TextDecoder().decode(decrypted);
};

/**
 * Decrypts AES-GCM ciphertext. Accepts either `{ ciphertext, iv }` + keyBundle/CryptoKey
 * or `(ciphertext, iv, keyBundle/CryptoKey)` for ergonomic call sites.
 */
export const decryptMessage = async (encryptedDataOrCiphertext, keyOrIv, maybeKey) => {
  const encryptedData =
    typeof encryptedDataOrCiphertext === 'string'
      ? { ciphertext: encryptedDataOrCiphertext, iv: keyOrIv }
      : encryptedDataOrCiphertext;
  const keyInput = typeof encryptedDataOrCiphertext === 'string' ? maybeKey : keyOrIv;

  if (!encryptedData?.ciphertext || !encryptedData?.iv || !keyInput) {
    throw new Error('Missing encrypted payload or decryption key');
  }

  const candidateKeys = keyInput.primaryKey
    ? [keyInput.primaryKey, keyInput.legacyKey].filter(Boolean)
    : [keyInput];

  let lastError;
  for (const key of candidateKeys) {
    try {
      return await decryptWithSingleKey(encryptedData.ciphertext, encryptedData.iv, key);
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError || new Error('Decryption failed');
};

export const generateGroupKey = async () =>
  window.crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, [
    'encrypt',
    'decrypt',
  ]);

export const exportSymmetricKey = async (key) => {
  const exported = await window.crypto.subtle.exportKey('raw', key);
  return uint8ToBase64(new Uint8Array(exported));
};

export const importSymmetricKey = async (base64Key) => {
  const rawKey = base64ToUint8(base64Key);
  return window.crypto.subtle.importKey(
    'raw',
    rawKey,
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt'],
  );
};

const deriveKeyFromPassphrase = async (passphrase, salt) => {
  const passphraseKey = await window.crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    { name: 'PBKDF2' },
    false,
    ['deriveKey'],
  );

  return window.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations: 100000,
      hash: 'SHA-256',
    },
    passphraseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
};

export const backupPrivateKey = async (passphrase, uid) => {
  const privateKey = await getPrivateKey(uid);
  if (!privateKey) throw new Error('No private key to backup');

  const exported = await window.crypto.subtle.exportKey('pkcs8', privateKey);
  const salt = window.crypto.getRandomValues(new Uint8Array(16));
  const encryptionKey = await deriveKeyFromPassphrase(passphrase, salt);
  const iv = window.crypto.getRandomValues(new Uint8Array(12));

  const ciphertext = await window.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    encryptionKey,
    exported,
  );

  return {
    ciphertext: uint8ToBase64(new Uint8Array(ciphertext)),
    salt: uint8ToBase64(salt),
    iv: uint8ToBase64(iv),
  };
};

export const recoverPrivateKey = async (backupData, passphrase, uid) => {
  try {
    const { ciphertext, salt, iv } = backupData;
    const encryptionKey = await deriveKeyFromPassphrase(passphrase, base64ToUint8(salt));

    const decrypted = await window.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: base64ToUint8(iv) },
      encryptionKey,
      base64ToUint8(ciphertext),
    );

    const privateKey = await window.crypto.subtle.importKey(
      'pkcs8',
      decrypted,
      { name: 'ECDH', namedCurve: 'P-256' },
      true,
      ['deriveKey', 'deriveBits'],
    );

    await storePrivateKey(privateKey, uid);
    return privateKey;
  } catch {
    throw new Error('Invalid Recovery Passphrase');
  }
};
