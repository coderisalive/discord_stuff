const multer = require('multer');
const { ZodError } = require('zod');
const { AppError } = require('../../domain/errors');
const { sendError } = require('../response');

const createErrorHandler = ({ logger, isProduction }) => {
  // eslint-disable-next-line no-unused-vars
  return (err, req, res, next) => {
    if (err instanceof AppError || (err && err.isOperational === true && Number.isInteger(err.statusCode))) {
      return sendError(res, {
        statusCode: err.statusCode,
        code: err.code,
        message: err.message,
        details: err.details,
      });
    }

    if (err instanceof ZodError) {
      return sendError(res, {
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'Invalid request payload',
        details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
    }

    if (err instanceof multer.MulterError) {
      const message =
        err.code === 'LIMIT_FILE_SIZE'
          ? 'Uploaded file exceeds the maximum allowed size'
          : err.message;
      return sendError(res, {
        statusCode: 400,
        code: 'UPLOAD_ERROR',
        message,
      });
    }

    if (err && err.message && err.message.startsWith('Not allowed by CORS')) {
      return sendError(res, {
        statusCode: 403,
        code: 'CORS_FORBIDDEN',
        message: 'Origin not allowed by CORS policy',
      });
    }

    logger?.error('Unhandled request error', {
      method: req.method,
      path: req.originalUrl,
      error: err,
    });

    return sendError(res, {
      statusCode: 500,
      code: 'INTERNAL_ERROR',
      message: isProduction ? 'Internal server error' : err?.message || 'Internal server error',
    });
  };
};

module.exports = { createErrorHandler };
