const path = require('path');
const { v4: uuidv4 } = require('uuid');
const {
  isAllowedVideoDeclaration,
  verifyVideoMagicBytes,
  sanitizeDisplayFileName,
} = require('../domain/videoSignature');
const {
  ForbiddenError,
  NotFoundError,
  ValidationError,
} = require('../domain/errors');
const { signDownloadToken, verifyDownloadToken } = require('../infrastructure/downloadToken');

const toPublicMovieDto = (movie) => {
  if (!movie) return null;
  const copy = { ...movie };
  delete copy.storageReference;
  return copy;
};

const createMovieUploadService = ({
  movieStorage,
  mediaProbe,
  movieRepository,
  watchPartyService,
  downloadSecret,
  maxFileBytes,
  maxChunkBytes,
  movieTtlMs,
  logger,
}) => {
  const uploadSessions = new Map();

  return {
    toPublicMovieDto,

    initUpload: async (requesterUid, { roomId, fileName, fileSize, mimeType, chunkSize, sha256Hint }) => {
      const room = await watchPartyService.assertHost(roomId, requesterUid);

      if (fileSize > maxFileBytes) {
        throw new ValidationError(`Movie file exceeds maximum limit of ${maxFileBytes} bytes`);
      }
      if (chunkSize > maxChunkBytes) {
        throw new ValidationError(`Chunk size exceeds maximum limit of ${maxChunkBytes} bytes`);
      }
      if (!isAllowedVideoDeclaration(fileName, mimeType)) {
        throw new ValidationError(
          `Unsupported video format (${mimeType}). Allowed: MP4, WebM, MKV, MOV.`,
        );
      }

      const uploadId = `upl_${uuidv4()}`;
      const movieId = `mov_${uuidv4()}`;
      const ext = path.extname(fileName).toLowerCase();
      const totalChunks = Math.ceil(fileSize / chunkSize);

      await movieStorage.initUploadSession(uploadId);
      await watchPartyService.markRoomUploading(room.roomId, requesterUid);

      const session = {
        uploadId,
        movieId,
        roomId: room.roomId,
        ownerId: requesterUid,
        originalFileName: sanitizeDisplayFileName(fileName),
        fileSize,
        mimeType,
        ext,
        chunkSize,
        totalChunks,
        sha256Hint: sha256Hint ? sha256Hint.toLowerCase() : null,
        status: 'uploading',
        createdAt: Date.now(),
      };
      uploadSessions.set(uploadId, session);

      return {
        uploadId,
        movieId,
        chunkSize,
        totalChunks,
      };
    },

    uploadChunk: async (requesterUid, { uploadId, chunkIndex, buffer }) => {
      const session = uploadSessions.get(uploadId);
      if (!session) throw new NotFoundError('Upload session not found or expired');
      if (session.ownerId !== requesterUid) {
        throw new ForbiddenError('You do not own this upload session');
      }
      if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
        throw new ValidationError('Chunk payload cannot be empty');
      }
      if (chunkIndex < 0 || chunkIndex >= session.totalChunks) {
        throw new ValidationError(`Chunk index ${chunkIndex} out of bounds (0..${session.totalChunks - 1})`);
      }
      if (buffer.length > maxChunkBytes) {
        throw new ValidationError('Chunk payload exceeds maximum chunk size');
      }

      if (chunkIndex === 0) {
        const sig = verifyVideoMagicBytes(buffer);
        if (!sig.valid) {
          throw new ValidationError('File binary signature is not a supported video container');
        }
      }

      const receivedBytes = await movieStorage.writeChunk({ uploadId, chunkIndex, buffer });
      return { uploadId, chunkIndex, receivedBytes };
    },

    getUploadStatus: async (requesterUid, uploadId) => {
      const session = uploadSessions.get(uploadId);
      if (!session) throw new NotFoundError('Upload session not found');
      if (session.ownerId !== requesterUid) {
        throw new ForbiddenError('You do not own this upload session');
      }

      const uploadedChunks = await movieStorage.getUploadedChunks(uploadId);
      return {
        uploadId,
        movieId: session.movieId,
        roomId: session.roomId,
        totalChunks: session.totalChunks,
        uploadedChunks,
        status: session.status,
      };
    },

    completeUpload: async (requesterUid, uploadId) => {
      const session = uploadSessions.get(uploadId);
      if (!session) throw new NotFoundError('Upload session not found');
      if (session.ownerId !== requesterUid) {
        throw new ForbiddenError('You do not own this upload session');
      }

      const uploadedChunks = await movieStorage.getUploadedChunks(uploadId);
      if (uploadedChunks.length !== session.totalChunks) {
        throw new ValidationError(
          `Upload incomplete: received ${uploadedChunks.length} of ${session.totalChunks} chunks`,
        );
      }

      const assembled = await movieStorage.assembleAndHash({
        uploadId,
        movieId: session.movieId,
        ext: session.ext,
        totalChunks: session.totalChunks,
      });

      const header = await movieStorage.readFileHeader(assembled.storageKey, 64);
      const signature = verifyVideoMagicBytes(header);
      if (!signature.valid) {
        await movieStorage.deleteMovieFile(assembled.storageKey);
        uploadSessions.delete(uploadId);
        throw new ValidationError('Assembled file failed video signature validation');
      }

      if (session.sha256Hint && session.sha256Hint !== assembled.sha256) {
        await movieStorage.deleteMovieFile(assembled.storageKey);
        uploadSessions.delete(uploadId);
        throw new ValidationError('Uploaded file SHA-256 mismatch');
      }

      const probeMeta = await mediaProbe.probeFile({
        filePath: assembled.absolutePath,
        fileSize: assembled.totalBytes,
        detectedContainer: signature.detectedContainer,
      });

      const now = Date.now();
      const movieRecord = {
        movieId: session.movieId,
        roomId: session.roomId,
        ownerId: requesterUid,
        originalFileName: session.originalFileName,
        fileSize: assembled.totalBytes,
        mimeType: session.mimeType,
        containerFormat: probeMeta.containerFormat,
        duration: probeMeta.duration,
        resolution: probeMeta.resolution,
        width: probeMeta.width,
        height: probeMeta.height,
        videoCodec: probeMeta.videoCodec,
        audioCodec: probeMeta.audioCodec,
        probeEngine: probeMeta.probeEngine,
        sha256: assembled.sha256,
        storageReference: assembled.storageKey,
        uploadedAt: now,
        expiresAt: now + movieTtlMs,
      };

      await movieRepository.saveMovie(movieRecord);
      uploadSessions.delete(uploadId);

      const roomState = await watchPartyService.attachMovieToRoom(
        session.roomId,
        requesterUid,
        toPublicMovieDto(movieRecord),
      );

      logger?.info('Movie upload verified and attached to watch party room', {
        movieId: movieRecord.movieId,
        roomId: session.roomId,
        fileSize: movieRecord.fileSize,
        probeEngine: movieRecord.probeEngine,
      });

      return {
        movie: toPublicMovieDto(movieRecord),
        roomState,
      };
    },

    cancelUpload: async (requesterUid, uploadId) => {
      const session = uploadSessions.get(uploadId);
      if (!session) throw new NotFoundError('Upload session not found');
      if (session.ownerId !== requesterUid) {
        throw new ForbiddenError('You do not own this upload session');
      }

      await movieStorage.cleanupUploadTemp(uploadId);
      uploadSessions.delete(uploadId);
      await watchPartyService.revertUploadingToCreated(session.roomId, requesterUid);
      return { cancelled: true, uploadId };
    },

    issueDownloadToken: async (requesterUid, roomId) => {
      const room = await watchPartyService.assertMember(roomId, requesterUid);
      if (!room.movieId) {
        throw new ValidationError('No movie has been uploaded for this room yet');
      }
      const movie = await movieRepository.findById(room.movieId);
      if (!movie) throw new NotFoundError('Movie not found');

      const { token, expiresAt } = signDownloadToken({
        roomId: room.roomId,
        movieId: movie.movieId,
        uid: requesterUid,
        secret: downloadSecret,
      });

      return {
        token,
        expiresAt,
        streamPath: `/watch-party/movies/${movie.movieId}/stream?token=${encodeURIComponent(token)}`,
        movie: toPublicMovieDto(movie),
      };
    },

    authorizeMovieDownload: async ({ movieId, signedToken, bearerUid, roomId }) => {
      const movie = await movieRepository.findById(movieId);
      if (!movie) throw new NotFoundError('Movie not found');

      if (signedToken) {
        const payload = verifyDownloadToken(signedToken, downloadSecret);
        if (!payload || payload.movieId !== movieId) {
          throw new ForbiddenError('Invalid or expired download token');
        }
        await watchPartyService.assertMember(payload.roomId, payload.uid);
      } else if (bearerUid) {
        const targetRoomId = roomId || movie.roomId;
        if (!targetRoomId) {
          throw new ForbiddenError('Room authorization required to download movie');
        }
        const room = await watchPartyService.assertMember(targetRoomId, bearerUid);
        if (room.movieId !== movieId) {
          throw new ForbiddenError('Movie does not belong to this room');
        }
      } else {
        throw new ForbiddenError('Download authorization required');
      }

      const stats = await movieStorage.getFileStats(movie.storageReference);
      return {
        movie: toPublicMovieDto(movie),
        storageKey: movie.storageReference,
        totalSize: stats.size,
      };
    },

    openMovieReadStream: ({ storageKey, start, end }) =>
      movieStorage.openReadStream({ storageKey, start, end }),

    deleteMovieArtifacts: async (movieId) => {
      const movie = await movieRepository.findById(movieId);
      if (movie) {
        await movieStorage.deleteMovieFile(movie.storageReference);
        await movieRepository.deleteById(movieId);
      }
    },
  };
};

module.exports = { createMovieUploadService, toPublicMovieDto };
