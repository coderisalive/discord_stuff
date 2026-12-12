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

      if (file.size > maxBytes) {
        throw new ValidationError(`File exceeds maximum allowed size of ${maxBytes} bytes`);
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
