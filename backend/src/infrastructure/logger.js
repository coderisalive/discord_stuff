const { env } = require('../config/env');

const LEVELS = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const SENSITIVE_KEYS = new Set([
  'password',
  'oldpassword',
  'newpassword',
  'confirmpassword',
  'token',
  'idtoken',
  'authorization',
  'privatekey',
  'encryptedprivatekey',
  'wrappedkey',
  'secret',
  'apikey',
  'otp',
  'emailotp',
  'smsotp',
  'otphash',
  'emailotphash',
  'smsotphash',
  'customtoken',
  'brevo_api_key',
  'diotp_api_key',
  'api-key',
  'firebase_service_account',
  'imagekit_private_key',
]);

const redact = (value, depth = 0) => {
  if (depth > 5 || value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map((item) => redact(item, depth + 1));
  if (value instanceof Error) {
    return {
      name: value.name,
      message: value.message,
      code: value.code,
      ...(env.NODE_ENV !== 'production' ? { stack: value.stack } : {}),
    };
  }
  if (typeof value === 'object') {
    const out = {};
    for (const [key, val] of Object.entries(value)) {
      if (SENSITIVE_KEYS.has(key.toLowerCase())) {
        out[key] = '[REDACTED]';
      } else {
        out[key] = redact(val, depth + 1);
      }
    }
    return out;
  }
  return value;
};

const createLogger = (minLevel = env.LOG_LEVEL) => {
  const threshold = LEVELS[minLevel] || LEVELS.info;

  const write = (level, message, meta = {}) => {
    if (LEVELS[level] < threshold) return;
    if (env.NODE_ENV === 'test' && level !== 'error') return;

    const entry = {
      timestamp: new Date().toISOString(),
      level,
      message,
      ...(meta && Object.keys(meta).length > 0 ? { meta: redact(meta) } : {}),
    };

    const line = JSON.stringify(entry);
    if (level === 'error') {
      console.error(line);
    } else if (level === 'warn') {
      console.warn(line);
    } else {
      console.log(line);
    }
  };

  return {
    debug: (message, meta) => write('debug', message, meta),
    info: (message, meta) => write('info', message, meta),
    warn: (message, meta) => write('warn', message, meta),
    error: (message, meta) => write('error', message, meta),
  };
};

const logger = createLogger();

module.exports = { logger, createLogger, redact };
