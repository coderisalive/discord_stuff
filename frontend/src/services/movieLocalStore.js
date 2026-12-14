/**
 * Local movie cache using Origin Private File System (OPFS) when supported for true
 * streaming disk writes, with automatic fallback to chunked IndexedDB storage.
 */

const IDB_NAME = 'bitchat-watchparty-movies';
const CHUNKS_STORE = 'movie-chunks';
const META_STORE = 'movie-meta';
const OPFS_DIR_NAME = 'watchparty-movies';

const supportsOpfs = () =>
  typeof navigator !== 'undefined' &&
  typeof navigator.storage?.getDirectory === 'function';

const openMovieDb = () =>
  new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(CHUNKS_STORE)) {
        db.createObjectStore(CHUNKS_STORE);
      }
      if (!db.objectStoreNames.contains(META_STORE)) {
        db.createObjectStore(META_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

const idbGet = async (storeName, key) => {
  const db = await openMovieDb();
  const tx = db.transaction(storeName, 'readonly');
  const req = tx.objectStore(storeName).get(key);
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result ?? null);
    req.onerror = () => reject(req.error);
  });
};

const idbPut = async (storeName, key, val) => {
  const db = await openMovieDb();
  const tx = db.transaction(storeName, 'readwrite');
  tx.objectStore(storeName).put(val, key);
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
};

const idbDelete = async (storeName, key) => {
  const db = await openMovieDb();
  const tx = db.transaction(storeName, 'readwrite');
  tx.objectStore(storeName).delete(key);
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
};

const getOpfsFolder = async () => {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle(OPFS_DIR_NAME, { create: true });
};

export const movieLocalStore = {
  getEngine: () => (supportsOpfs() ? 'opfs' : 'indexeddb'),

  getMeta: async (movieId) => idbGet(META_STORE, movieId),

  saveMeta: async (movieId, meta) => idbPut(META_STORE, movieId, meta),

  getDownloadedBytes: async (movieId) => {
    const meta = await idbGet(META_STORE, movieId);
    return meta?.downloadedBytes || 0;
  },

  /**
   * Opens an appendable writer for streaming downloaded chunks to disk/IDB.
   */
  openWriter: async (movieId, { resumeOffset = 0, mimeType = 'video/mp4' } = {}) => {
    if (supportsOpfs()) {
      try {
        const folder = await getOpfsFolder();
        const fileHandle = await folder.getFileHandle(`${movieId}.bin`, { create: true });
        if (typeof fileHandle.createWritable === 'function') {
          const writable = await fileHandle.createWritable({ keepExistingData: resumeOffset > 0 });
          if (resumeOffset > 0) {
            await writable.seek(resumeOffset);
          } else {
            await writable.truncate(0);
          }

          let written = resumeOffset;
          return {
            writeChunk: async (uint8) => {
              await writable.write(uint8);
              written += uint8.byteLength;
              await idbPut(META_STORE, movieId, {
                movieId,
                engine: 'opfs',
                mimeType,
                downloadedBytes: written,
                verified: false,
              });
            },
            close: async () => {
              await writable.close();
            },
            getFileOrBlob: async () => fileHandle.getFile(),
          };
        }
      } catch {
        // Fall through to IndexedDB chunk writer if OPFS writable is unavailable
      }
    }

    const existingMeta = await idbGet(META_STORE, movieId);
    let chunkCount = resumeOffset > 0 ? existingMeta?.chunkCount || 0 : 0;
    let written = resumeOffset > 0 ? existingMeta?.downloadedBytes || 0 : 0;

    return {
      writeChunk: async (uint8) => {
        const blobPart = new Blob([uint8], { type: mimeType });
        await idbPut(CHUNKS_STORE, `${movieId}:${chunkCount}`, blobPart);
        chunkCount += 1;
        written += uint8.byteLength;
        await idbPut(META_STORE, movieId, {
          movieId,
          engine: 'indexeddb',
          mimeType,
          chunkCount,
          downloadedBytes: written,
          verified: false,
        });
      },
      close: async () => {},
      getFileOrBlob: async () => {
        const meta = await idbGet(META_STORE, movieId);
        const parts = [];
        for (let i = 0; i < (meta?.chunkCount || 0); i += 1) {
          const part = await idbGet(CHUNKS_STORE, `${movieId}:${i}`);
          if (part) parts.push(part);
        }
        return new Blob(parts, { type: mimeType });
      },
    };
  },

  getVerifiedBlob: async (movieId) => {
    const meta = await idbGet(META_STORE, movieId);
    if (!meta?.verified) return null;

    if (meta.engine === 'opfs' && supportsOpfs()) {
      try {
        const folder = await getOpfsFolder();
        const fileHandle = await folder.getFileHandle(`${movieId}.bin`);
        return await fileHandle.getFile();
      } catch {
        return null;
      }
    }

    const parts = [];
    for (let i = 0; i < (meta.chunkCount || 0); i += 1) {
      const part = await idbGet(CHUNKS_STORE, `${movieId}:${i}`);
      if (part) parts.push(part);
    }
    return parts.length > 0 ? new Blob(parts, { type: meta.mimeType || 'video/mp4' }) : null;
  },

  markVerified: async (movieId, sha256) => {
    const meta = (await idbGet(META_STORE, movieId)) || { movieId };
    await idbPut(META_STORE, movieId, { ...meta, verified: true, sha256 });
  },

  deleteMovie: async (movieId) => {
    const meta = await idbGet(META_STORE, movieId);
    if (meta?.chunkCount) {
      for (let i = 0; i < meta.chunkCount; i += 1) {
        await idbDelete(CHUNKS_STORE, `${movieId}:${i}`);
      }
    }
    await idbDelete(META_STORE, movieId);

    if (supportsOpfs()) {
      try {
        const folder = await getOpfsFolder();
        await folder.removeEntry(`${movieId}.bin`);
      } catch {
        // Ignore missing OPFS file
      }
    }
  },
};
