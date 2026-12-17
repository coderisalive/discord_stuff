/**
 * Authenticates Socket.IO handshakes using Firebase ID tokens.
 * Rejects unauthenticated connections and never trusts client-supplied UIDs.
 */
const createSocketAuthMiddleware = ({ getAuth, logger }) => {
  return async (socket, next) => {
    try {
      const authToken =
        socket.handshake.auth?.token ||
        (socket.handshake.headers?.authorization?.startsWith('Bearer ')
          ? socket.handshake.headers.authorization.slice(7).trim()
          : null);

      if (!authToken) {
        return next(new Error('UNAUTHORIZED: Missing authentication token'));
      }

      const authClient = getAuth();
      if (!authClient) {
        return next(new Error('SERVICE_UNAVAILABLE: Auth provider not configured'));
      }

      const decoded = await authClient.verifyIdToken(authToken, true);
      socket.data.user = {
        uid: decoded.uid,
        email: decoded.email ? decoded.email.toLowerCase() : null,
        name: decoded.name || null,
      };
      return next();
    } catch (err) {
      logger?.warn('Socket authentication failed', { socketId: socket.id, error: err });
      return next(new Error('UNAUTHORIZED: Invalid or expired token'));
    }
  };
};

module.exports = { createSocketAuthMiddleware };
