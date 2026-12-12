const { UnauthorizedError, ServiceUnavailableError } = require('../../domain/errors');

/**
 * Verifies Firebase ID tokens from `Authorization: Bearer <token>`.
 * Never falls back to mock identities.
 */
const createAuthMiddleware = ({ getAuth }) => {
  return async (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return next(new UnauthorizedError('Not authorized, missing Bearer token'));
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      return next(new UnauthorizedError('Not authorized, empty token'));
    }

    const authClient = getAuth();
    if (!authClient) {
      return next(new ServiceUnavailableError('Authentication provider is not configured'));
    }

    try {
      const decodedToken = await authClient.verifyIdToken(token);
      req.user = decodedToken;
      return next();
    } catch {
      return next(new UnauthorizedError('Not authorized, token invalid or expired'));
    }
  };
};

module.exports = { createAuthMiddleware };
