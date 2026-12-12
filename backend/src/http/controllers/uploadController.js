const multer = require('multer');
const { sendSuccess } = require('../response');
const { ALLOWED_MIME_TYPES } = require('../../services/uploadService');
const { ValidationError } = require('../../domain/errors');

const createUploadMiddleware = (maxBytes) => {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxBytes, files: 1 },
    fileFilter: (req, file, cb) => {
      if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
        return cb(new ValidationError(`Unsupported file type: ${file.mimetype}`));
      }
      return cb(null, true);
    },
  });
  return upload.single('image');
};

const createUploadController = ({ uploadService }) => ({
  uploadMedia: async (req, res) => {
    const skipTrack = req.query.skipTrack === 'true';
    const result = await uploadService.uploadMedia({
      file: req.file,
      uploaderUid: req.user.uid,
      skipTrack,
    });
    return sendSuccess(res, result, { statusCode: 201 });
  },
});

module.exports = { createUploadController, createUploadMiddleware };
