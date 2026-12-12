const { sendSuccess } = require('../response');

const createHealthController = ({ isFirebaseConfigured, isMediaConfigured }) => ({
  liveness: (req, res) => {
    return sendSuccess(res, {
      status: 'ok',
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  },

  readiness: (req, res) => {
    const firebaseReady = isFirebaseConfigured();
    const mediaReady = isMediaConfigured();
    const statusCode = firebaseReady ? 200 : 503;

    return sendSuccess(
      res,
      {
        status: firebaseReady ? 'ready' : 'degraded',
        dependencies: {
          firebase: firebaseReady ? 'up' : 'unconfigured',
          mediaStorage: mediaReady ? 'up' : 'unconfigured',
        },
      },
      { statusCode },
    );
  },
});

module.exports = { createHealthController };
