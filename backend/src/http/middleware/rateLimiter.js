const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const { env } = require('../../config/env');

const createLimiters = () => {
  const jsonHandler = (req, res) => {
    res.status(429).json({
      success: false,
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many requests, please try again later.',
      },
    });
  };

  const userOrIpKey = (req) => {
    if (req.user?.uid) return `uid:${req.user.uid}`;
    return ipKeyGenerator(req.ip || 'unknown');
  };

  const apiLimiter = rateLimit({
    windowMs: env.RATE_LIMIT_WINDOW_MS,
    max: env.RATE_LIMIT_MAX,
    standardHeaders: true,
    legacyHeaders: false,
    handler: jsonHandler,
  });

  const authLimiter = rateLimit({
    windowMs: env.RATE_LIMIT_WINDOW_MS,
    max: env.AUTH_RATE_LIMIT_MAX,
    standardHeaders: true,
    legacyHeaders: false,
    handler: jsonHandler,
  });

  // Dedicated 1-minute per-user/IP window for interactive user discovery search
  const searchLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: env.SEARCH_RATE_LIMIT_MAX || 60,
    keyGenerator: userOrIpKey,
    standardHeaders: true,
    legacyHeaders: false,
    handler: jsonHandler,
  });

  const uploadLimiter = rateLimit({
    windowMs: env.RATE_LIMIT_WINDOW_MS,
    max: env.UPLOAD_RATE_LIMIT_MAX,
    keyGenerator: userOrIpKey,
    standardHeaders: true,
    legacyHeaders: false,
    handler: jsonHandler,
  });

  return { apiLimiter, authLimiter, searchLimiter, uploadLimiter };
};

module.exports = { createLimiters };
