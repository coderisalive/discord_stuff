const express = require('express');
const multer = require('multer');
const { sendSuccess, sendError } = require('../response');
const { ValidationError } = require('../../domain/errors');

const createChunkUploadMiddleware = (maxChunkBytes) => {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxChunkBytes, files: 1 },
  });
  const singleChunk = upload.single('chunk');
  const rawBinary = express.raw({ type: 'application/octet-stream', limit: maxChunkBytes });

  return (req, res, next) => {
    const contentType = req.headers['content-type'] || '';
    if (contentType.includes('multipart/form-data')) {
      return singleChunk(req, res, next);
    }
    return rawBinary(req, res, next);
  };
};

const parseRangeHeader = (rangeHeader, totalSize) => {
  if (!rangeHeader || !rangeHeader.startsWith('bytes=')) return null;
  const spec = rangeHeader.replace('bytes=', '').trim();
  const [startStr, endStr] = spec.split('-');
  const start = startStr ? Number.parseInt(startStr, 10) : 0;
  const end = endStr ? Number.parseInt(endStr, 10) : totalSize - 1;

  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end >= totalSize ||
    start > end
  ) {
    return { invalid: true };
  }
  return { invalid: false, start, end };
};

const createWatchPartyController = ({
  watchPartyService,
  movieUploadService,
  getRealtimeEmitter,
}) => ({
  createRoom: async (req, res) => {
    const snapshot = await watchPartyService.createRoom(req.user.uid, req.body);
    return sendSuccess(res, snapshot, { statusCode: 201 });
  },

  getRoom: async (req, res) => {
    const snapshot = await watchPartyService.getRoomState(req.user.uid, req.params.roomId);
    return sendSuccess(res, snapshot);
  },

  joinRoom: async (req, res) => {
    const snapshot = await watchPartyService.joinRoom(req.user.uid, req.body);
    getRealtimeEmitter()?.toWatchParty(snapshot.room.roomId, 'movie:state', snapshot);
    return sendSuccess(res, snapshot);
  },

  leaveRoom: async (req, res) => {
    const { snapshot, closed } = await watchPartyService.leaveRoom(
      req.user.uid,
      req.params.roomId,
    );
    getRealtimeEmitter()?.toWatchParty(req.params.roomId, 'movie:state', snapshot);
    return sendSuccess(res, { ...snapshot, closed });
  },

  closeRoom: async (req, res) => {
    const snapshot = await watchPartyService.closeRoom(req.user.uid, req.params.roomId);
    getRealtimeEmitter()?.toWatchParty(req.params.roomId, 'movie:state', snapshot);
    return sendSuccess(res, snapshot);
  },

  initUpload: async (req, res) => {
    const session = await movieUploadService.initUpload(req.user.uid, req.body);
    const roomState = await watchPartyService.getRoomState(req.user.uid, req.body.roomId);
    getRealtimeEmitter()?.toWatchParty(req.body.roomId, 'movie:state', roomState);
    return sendSuccess(res, session, { statusCode: 201 });
  },

  uploadChunk: async (req, res) => {
    const buffer = req.file?.buffer || (Buffer.isBuffer(req.body) ? req.body : null);
    if (!buffer) {
      throw new ValidationError('Missing binary chunk payload');
    }

    const result = await movieUploadService.uploadChunk(req.user.uid, {
      uploadId: req.params.uploadId,
      chunkIndex: Number(req.params.chunkIndex),
      buffer,
    });
    return sendSuccess(res, result);
  },

  getUploadStatus: async (req, res) => {
    const status = await movieUploadService.getUploadStatus(req.user.uid, req.params.uploadId);
    return sendSuccess(res, status);
  },

  completeUpload: async (req, res) => {
    const { movie, roomState } = await movieUploadService.completeUpload(
      req.user.uid,
      req.params.uploadId,
    );
    getRealtimeEmitter()?.toWatchParty(roomState.room.roomId, 'movie:state', roomState);
    return sendSuccess(res, { movie, roomState });
  },

  cancelUpload: async (req, res) => {
    const resData = await movieUploadService.cancelUpload(req.user.uid, req.params.uploadId);
    return sendSuccess(res, resData);
  },

  issueDownloadToken: async (req, res) => {
    const result = await movieUploadService.issueDownloadToken(req.user.uid, req.params.roomId);
    return sendSuccess(res, result);
  },

  streamMovie: async (req, res) => {
    const signedToken = typeof req.query.token === 'string' ? req.query.token : null;
    const roomId = typeof req.query.roomId === 'string' ? req.query.roomId : null;
    const { movie, storageKey, totalSize } = await movieUploadService.authorizeMovieDownload({
      movieId: req.params.movieId,
      signedToken,
      bearerUid: req.user?.uid || null,
      roomId,
    });

    const parsedRange = parseRangeHeader(req.headers.range, totalSize);
    if (parsedRange?.invalid) {
      res.setHeader('Content-Range', `bytes */${totalSize}`);
      return sendError(res, {
        statusCode: 416,
        code: 'RANGE_NOT_SATISFIABLE',
        message: 'Requested byte range is out of bounds',
      });
    }

    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', movie.mimeType || 'application/octet-stream');
    res.setHeader('X-Content-Sha256', movie.sha256);
    res.setHeader('Cache-Control', 'private, no-store');

    if (parsedRange) {
      const { start, end } = parsedRange;
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
      res.setHeader('Content-Length', end - start + 1);
      const stream = movieUploadService.openMovieReadStream({ storageKey, start, end });
      stream.on('error', (err) => {
        if (!res.headersSent) {
          sendError(res, { statusCode: 500, code: 'STREAM_ERROR', message: err.message });
        } else {
          res.destroy(err);
        }
      });
      return stream.pipe(res);
    }

    res.status(200);
    res.setHeader('Content-Length', totalSize);
    const stream = movieUploadService.openMovieReadStream({ storageKey });
    stream.on('error', (err) => {
      if (!res.headersSent) {
        sendError(res, { statusCode: 500, code: 'STREAM_ERROR', message: err.message });
      } else {
        res.destroy(err);
      }
    });
    return stream.pipe(res);
  },
});

module.exports = { createWatchPartyController, createChunkUploadMiddleware, parseRangeHeader };
