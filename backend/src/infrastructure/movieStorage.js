const crypto = require('crypto');
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');

const resolveSafePath = (rootDir, ...segments) => {
  const base = path.resolve(rootDir);
  const resolved = path.resolve(base, ...segments);
  if (resolved !== base && !resolved.startsWith(`${base}${path.sep}`)) {
    throw new Error('Path traversal attempt rejected');
  }
  return resolved;
};

const createLocalMovieStorage = ({ rootDir, logger }) => {
  let baseDir = path.resolve(rootDir);
  let tmpDir = resolveSafePath(baseDir, 'tmp');
  let filesDir = resolveSafePath(baseDir, 'files');

  const ensureDirs = async () => {
    try {
      await fsp.mkdir(tmpDir, { recursive: true });
      await fsp.mkdir(filesDir, { recursive: true });
    } catch (err) {
      if (err && (err.code === 'EACCES' || err.code === 'EROFS' || err.code === 'EPERM')) {
        const fallbackBase = path.join(os.tmpdir(), 'freindsflow-movies');
        if (baseDir !== fallbackBase) {
          logger?.warn('Movie storage directory not writable; falling back to temp directory', {
            requestedDir: baseDir,
            fallbackDir: fallbackBase,
          });
          baseDir = fallbackBase;
          tmpDir = resolveSafePath(baseDir, 'tmp');
          filesDir = resolveSafePath(baseDir, 'files');
          await fsp.mkdir(tmpDir, { recursive: true });
          await fsp.mkdir(filesDir, { recursive: true });
          return;
        }
      }
      throw err;
    }
  };

  return {
    ensureDirs,

    initUploadSession: async (uploadId) => {
      await ensureDirs();
      const sessionDir = resolveSafePath(tmpDir, uploadId);
      await fsp.mkdir(sessionDir, { recursive: true });
      return sessionDir;
    },

    writeChunk: async ({ uploadId, chunkIndex, buffer }) => {
      await ensureDirs();
      const sessionDir = resolveSafePath(tmpDir, uploadId);
      await fsp.mkdir(sessionDir, { recursive: true });
      const chunkPath = resolveSafePath(sessionDir, `${chunkIndex}.part`);
      await fsp.writeFile(chunkPath, buffer);
      return buffer.length;
    },

    readChunkHeader: async ({ uploadId, chunkIndex = 0, bytes = 64 }) => {
      const chunkPath = resolveSafePath(tmpDir, uploadId, `${chunkIndex}.part`);
      const handle = await fsp.open(chunkPath, 'r');
      try {
        const buf = Buffer.alloc(bytes);
        const { bytesRead } = await handle.read(buf, 0, bytes, 0);
        return buf.subarray(0, bytesRead);
      } finally {
        await handle.close();
      }
    },

    getUploadedChunks: async (uploadId) => {
      try {
        const sessionDir = resolveSafePath(tmpDir, uploadId);
        const entries = await fsp.readdir(sessionDir);
        return entries
          .filter((name) => name.endsWith('.part'))
          .map((name) => Number.parseInt(name.replace('.part', ''), 10))
          .filter((n) => Number.isInteger(n) && n >= 0)
          .sort((a, b) => a - b);
      } catch {
        return [];
      }
    },

    /**
     * Streams chunks sequentially to final storage while computing SHA-256 incrementally.
     */
    assembleAndHash: async ({ uploadId, movieId, ext, totalChunks }) => {
      await ensureDirs();
      const safeExt = ext.startsWith('.') ? ext : `.${ext}`;
      const storageKey = `${movieId}${safeExt}`;
      const targetPath = resolveSafePath(filesDir, storageKey);
      const sessionDir = resolveSafePath(tmpDir, uploadId);

      const hash = crypto.createHash('sha256');
      let totalBytes = 0;

      const writeStream = fs.createWriteStream(targetPath);

      try {
        for (let idx = 0; idx < totalChunks; idx += 1) {
          const chunkPath = resolveSafePath(sessionDir, `${idx}.part`);
          await new Promise((resolve, reject) => {
            const rs = fs.createReadStream(chunkPath);
            rs.on('data', (chunk) => {
              hash.update(chunk);
              totalBytes += chunk.length;
            });
            rs.on('error', reject);
            rs.on('end', resolve);
            rs.pipe(writeStream, { end: false });
          });
        }

        await new Promise((resolve, reject) => {
          writeStream.on('error', reject);
          writeStream.on('finish', resolve);
          writeStream.end();
        });
      } catch (err) {
        writeStream.destroy();
        await fsp.rm(targetPath, { force: true }).catch(() => {});
        throw err;
      }

      await fsp.rm(sessionDir, { recursive: true, force: true }).catch(() => {});

      return {
        storageKey,
        absolutePath: targetPath,
        sha256: hash.digest('hex'),
        totalBytes,
      };
    },

    cleanupUploadTemp: async (uploadId) => {
      try {
        const sessionDir = resolveSafePath(tmpDir, uploadId);
        await fsp.rm(sessionDir, { recursive: true, force: true });
      } catch {
        // Ignore missing temp directory
      }
    },

    getFileStats: async (storageKey) => {
      const targetPath = resolveSafePath(filesDir, storageKey);
      return fsp.stat(targetPath);
    },

    readFileHeader: async (storageKey, bytes = 64) => {
      const targetPath = resolveSafePath(filesDir, storageKey);
      const handle = await fsp.open(targetPath, 'r');
      try {
        const buf = Buffer.alloc(bytes);
        const { bytesRead } = await handle.read(buf, 0, bytes, 0);
        return buf.subarray(0, bytesRead);
      } finally {
        await handle.close();
      }
    },

    openReadStream: ({ storageKey, start, end }) => {
      const targetPath = resolveSafePath(filesDir, storageKey);
      const opts = {};
      if (typeof start === 'number') opts.start = start;
      if (typeof end === 'number') opts.end = end;
      return fs.createReadStream(targetPath, opts);
    },

    deleteMovieFile: async (storageKey) => {
      if (!storageKey) return;
      try {
        const targetPath = resolveSafePath(filesDir, storageKey);
        await fsp.rm(targetPath, { force: true });
      } catch {
        // Ignore already deleted file
      }
    },

    resolveMovieAbsolutePath: (storageKey) => resolveSafePath(filesDir, storageKey),
  };
};

module.exports = { createLocalMovieStorage, resolveSafePath };
