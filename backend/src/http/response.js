const sendSuccess = (res, data = null, { statusCode = 200, meta = undefined } = {}) => {
  const body = { success: true, data };
  if (meta !== undefined) {
    body.meta = meta;
  }
  return res.status(statusCode).json(body);
};

const sendError = (res, { statusCode = 500, code = 'INTERNAL_ERROR', message = 'Internal server error', details = undefined } = {}) => {
  const error = { code, message };
  if (details !== undefined && details !== null) {
    error.details = details;
  }
  return res.status(statusCode).json({ success: false, error });
};

module.exports = { sendSuccess, sendError };
