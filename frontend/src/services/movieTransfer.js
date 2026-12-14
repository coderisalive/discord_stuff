import { watchPartyApi } from './watchPartyApi';
import { movieLocalStore } from './movieLocalStore';
import { computeBlobSha256 } from '../utils/sha256Stream';

const DEFAULT_CHUNK_SIZE = 2 * 1024 * 1024;
const MAX_CHUNK_RETRIES = 3;

const sleep = (ms) => new Promise((res) => setTimeout(res, ms));

/**
 * Uploads a selected local movie file in resumable chunks with retry and cancellation.
 */
export const uploadMovieInChunks = async ({
  roomId,
  file,
  existingUploadId = null,
  chunkSize = DEFAULT_CHUNK_SIZE,
  signal,
  onProgress,
}) => {
  let uploadId = existingUploadId;
  let totalChunks = Math.ceil(file.size / chunkSize);
  let uploadedSet = new Set();

  if (uploadId) {
    const status = await watchPartyApi.getUploadStatus(uploadId);
    totalChunks = status.totalChunks;
    uploadedSet = new Set(status.uploadedChunks || []);
  } else {
    const init = await watchPartyApi.initUpload({
      roomId,
      fileName: file.name,
      fileSize: file.size,
      mimeType: file.type || 'video/mp4',
      chunkSize,
    });
    uploadId = init.uploadId;
    totalChunks = init.totalChunks;
  }

  let uploadedBytes = uploadedSet.size * chunkSize;
  const startTime = Date.now();

  for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex += 1) {
    if (signal?.aborted) {
      throw new DOMException('Upload paused or cancelled', 'AbortError');
    }
    if (uploadedSet.has(chunkIndex)) continue;

    const start = chunkIndex * chunkSize;
    const end = Math.min(start + chunkSize, file.size);
    const slice = file.slice(start, end);

    let lastErr;
    for (let attempt = 0; attempt < MAX_CHUNK_RETRIES; attempt += 1) {
      try {
        await watchPartyApi.uploadChunk(uploadId, chunkIndex, slice, signal);
        lastErr = null;
        break;
      } catch (err) {
        if (signal?.aborted || err?.name === 'AbortError' || err?.name === 'CanceledError') {
          throw new DOMException('Upload cancelled', 'AbortError');
        }
        lastErr = err;
        await sleep(300 * (attempt + 1));
      }
    }
    if (lastErr) throw lastErr;

    uploadedBytes = Math.min(file.size, uploadedBytes + (end - start));
    const elapsedSec = Math.max(0.1, (Date.now() - startTime) / 1000);
    const speed = uploadedBytes / elapsedSec;
    onProgress?.({
      uploadId,
      uploadedBytes,
      totalBytes: file.size,
      progress: Math.min(99, Math.round((uploadedBytes / file.size) * 100)),
      bytesPerSecond: speed,
    });
  }

  const completed = await watchPartyApi.completeUpload(uploadId);
  onProgress?.({
    uploadId,
    uploadedBytes: file.size,
    totalBytes: file.size,
    progress: 100,
    bytesPerSecond: 0,
  });

  return completed;
};

/**
 * Streams a movie download to OPFS/IndexedDB with Range pause/resume, live speed/ETA,
 * and strict SHA-256 verification against the authoritative server hash.
 */
export const downloadMovieWithResume = async ({
  roomId,
  movie,
  signal,
  onProgress,
}) => {
  // Check if already cached and verified locally
  const existingBlob = await movieLocalStore.getVerifiedBlob(movie.movieId);
  if (existingBlob && existingBlob.size === movie.fileSize) {
    onProgress?.({
      status: 'verified',
      downloadedBytes: movie.fileSize,
      totalBytes: movie.fileSize,
      progress: 100,
      bytesPerSecond: 0,
      etaSeconds: 0,
    });
    return existingBlob;
  }

  const tokenData = await watchPartyApi.issueDownloadToken(roomId);
  const streamUrl = watchPartyApi.getAbsoluteStreamUrl(tokenData.streamPath);

  const resumeOffset = await movieLocalStore.getDownloadedBytes(movie.movieId);
  const writer = await movieLocalStore.openWriter(movie.movieId, {
    resumeOffset: resumeOffset < movie.fileSize ? resumeOffset : 0,
    mimeType: movie.mimeType || 'video/mp4',
  });

  let downloadedBytes = resumeOffset < movie.fileSize ? resumeOffset : 0;
  const startTime = Date.now();
  let sessionBytes = 0;

  try {
    const headers = downloadedBytes > 0 ? { Range: `bytes=${downloadedBytes}-` } : {};
    const response = await fetch(streamUrl, { headers, signal });
    if (!response.ok && response.status !== 206) {
      throw new Error(`Download failed with status ${response.status}`);
    }

    if (response.status === 200 && downloadedBytes > 0) {
      // Server ignored range; restart cleanly from byte 0
      await writer.close();
      await movieLocalStore.deleteMovie(movie.movieId);
      const freshWriter = await movieLocalStore.openWriter(movie.movieId, {
        resumeOffset: 0,
        mimeType: movie.mimeType || 'video/mp4',
      });
      return await streamAndVerify({
        response,
        writer: freshWriter,
        movie,
        initialBytes: 0,
        startTime,
        onProgress,
      });
    }

    return await streamAndVerify({
      response,
      writer,
      movie,
      initialBytes: downloadedBytes,
      sessionBytes,
      startTime,
      onProgress,
    });
  } catch (err) {
    await writer.close().catch(() => {});
    throw err;
  }
};

const streamAndVerify = async ({
  response,
  writer,
  movie,
  initialBytes,
  startTime,
  onProgress,
}) => {
  let downloadedBytes = initialBytes;
  let sessionBytes = 0;

  if (response.body?.getReader) {
    const reader = response.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      await writer.writeChunk(value);
      downloadedBytes += value.byteLength;
      sessionBytes += value.byteLength;

      const elapsedSec = Math.max(0.1, (Date.now() - startTime) / 1000);
      const bytesPerSecond = sessionBytes / elapsedSec;
      const remaining = Math.max(0, movie.fileSize - downloadedBytes);
      const etaSeconds = bytesPerSecond > 0 ? Math.ceil(remaining / bytesPerSecond) : null;

      onProgress?.({
        status: 'downloading',
        downloadedBytes,
        totalBytes: movie.fileSize,
        progress: Math.min(99, Math.round((downloadedBytes / movie.fileSize) * 100)),
        bytesPerSecond,
        etaSeconds,
      });
    }
  } else {
    const buf = new Uint8Array(await response.arrayBuffer());
    await writer.writeChunk(buf);
    downloadedBytes += buf.byteLength;
  }

  await writer.close();
  onProgress?.({
    status: 'verifying',
    downloadedBytes,
    totalBytes: movie.fileSize,
    progress: 99,
    bytesPerSecond: 0,
    etaSeconds: 0,
  });

  const fileOrBlob = await writer.getFileOrBlob();
  if (fileOrBlob.size !== movie.fileSize) {
    await movieLocalStore.deleteMovie(movie.movieId);
    throw new Error('Downloaded file size mismatch — file appears incomplete.');
  }

  const computedHash = await computeBlobSha256(fileOrBlob);
  if (computedHash !== movie.sha256) {
    await movieLocalStore.deleteMovie(movie.movieId);
    throw new Error('SHA-256 verification failed — file may be corrupted.');
  }

  await movieLocalStore.markVerified(movie.movieId, computedHash);
  onProgress?.({
    status: 'verified',
    downloadedBytes: movie.fileSize,
    totalBytes: movie.fileSize,
    progress: 100,
    bytesPerSecond: 0,
    etaSeconds: 0,
  });

  return fileOrBlob;
};
