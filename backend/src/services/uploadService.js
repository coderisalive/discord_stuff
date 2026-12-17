const path = require('path');
const { v4: uuidv4 } = require('uuid');
const { ValidationError } = require('../domain/errors');

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/mpeg',
]);

const matchesMagicBytes = (buffer, mimeType) => {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) return false;
  switch (mimeType) {
    case 'image/jpeg':
      return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    case 'image/png':
      return (
        buffer.length >= 8 &&
        buffer[0] === 0x89 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x4e &&
        buffer[3] === 0x47 &&
        buffer[4] === 0x0d &&
        buffer[5] === 0x0a &&
        buffer[6] === 0x1a &&
        buffer[7] === 0x0a
      );
    case 'image/gif': {
      const header = buffer.subarray(0, 6).toString('ascii');
      return header === 'GIF87a' || header === 'GIF89a';
    }
    case 'image/webp':
      return (
        buffer.length >= 12 &&
        buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buffer.subarray(8, 12).toString('ascii') === 'WEBP'
      );
    case 'audio/ogg':
      return buffer.subarray(0, 4).toString('ascii') === 'OggS';
    case 'audio/webm':
      return buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3;
    case 'audio/mp4':
      return buffer.length >= 8 && buffer.subarray(4, 8).toString('ascii') === 'ftyp';
    case 'audio/mpeg': {
      const hasId3 = buffer.subarray(0, 3).toString('ascii') === 'ID3';
      const hasFrameSync = buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0;
      return hasId3 || hasFrameSync;
    }
    default:
      return false;
  }
};

const createUploadService = ({ mediaStorage, uploadRepository, maxBytes, logger }) => {
  return {
    ALLOWED_MIME_TYPES,

    uploadMedia: async ({ file, uploaderUid, skipTrack = false }) => {
      if (!file) {
        throw new ValidationError('No file uploaded');
      }

      if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
        throw new ValidationError(`Unsupported media type: ${file.mimetype}`);
      }

      if (skipTrack && !file.mimetype.startsWith('image/')) {
        throw new ValidationError('Only avatar image uploads can skip temporary tracking');
      }

      if (file.size > maxBytes) {
        throw new ValidationError(`File exceeds maximum allowed size of ${maxBytes} bytes`);
      }

      if (!matchesMagicBytes(file.buffer, file.mimetype)) {
        throw new ValidationError('File binary signature does not match declared media type');
      }

      const safeExt = path.extname(file.originalname || '').replace(/[^a-zA-Z0-9.]/g, '') || '';
      const fileName = `chat_${Date.now()}_${uuidv4()}${safeExt}`;
      const folder = skipTrack ? '/avatars/' : '/chat_uploads/';

      const uploaded = await mediaStorage.uploadFile({
        buffer: file.buffer,
        fileName,
        folder,
      });

      if (!skipTrack) {
        try {
          await uploadRepository.trackUpload({
            fileId: uploaded.fileId,
            fileUrl: uploaded.url,
            uploaderUid,
            mimeType: file.mimetype,
            sizeBytes: file.size,
            createdAt: Date.now(),
          });
        } catch (err) {
          logger?.error('Failed to track upload in Firestore', {
            fileId: uploaded.fileId,
            error: err,
          });
        }
      }

      return {
        url: uploaded.url,
        fileId: uploaded.fileId,
      };
    },
  };
};

module.exports = { createUploadService, ALLOWED_MIME_TYPES };
