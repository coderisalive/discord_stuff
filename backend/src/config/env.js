const dotenv = require('dotenv');
const { z } = require('zod');

dotenv.config();

const DEFAULT_CORS_PATTERNS = [
  '^http://localhost:\\d+$',
  '^http://127\\.0\\.0\\.1:\\d+$',
  '^https://bit-chathub\\.vercel\\.app$',
  '^https://bit-chathub-.*\\.vercel\\.app$',
  '^https://bit-chathub\\.onrender\\.com$',
];

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5001),
  CORS_ORIGINS: z.string().optional(),
  FIREBASE_SERVICE_ACCOUNT: z.string().optional(),
  FIREBASE_DATABASE_URL: z.string().url().optional(),
  FIREBASE_API_KEY: z.string().optional(),
  IMAGEKIT_PUBLIC_KEY: z.string().optional(),
  IMAGEKIT_PRIVATE_KEY: z.string().optional(),
  IMAGEKIT_URL_ENDPOINT: z.string().optional(),
  REDIS_URL: z.string().optional(),
  UPLOAD_MAX_BYTES: z.coerce.number().int().positive().default(5 * 1024 * 1024),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(15 * 60 * 1000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(300),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(20),
  UPLOAD_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(30),
  GAME_TTL_MS: z.coerce.number().int().positive().default(2 * 60 * 60 * 1000),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
});

const parseEnv = (rawEnv = process.env) => {
  const parsed = envSchema.parse(rawEnv);

  const corsAllowedOrigins = parsed.CORS_ORIGINS
    ? parsed.CORS_ORIGINS.split(',')
        .map((origin) => origin.trim())
        .filter(Boolean)
    : [];

  return {
    ...parsed,
    corsAllowedOrigins,
    corsAllowedPatterns: DEFAULT_CORS_PATTERNS.map((pattern) => new RegExp(pattern)),
  };
};

const env = parseEnv();

module.exports = { env, parseEnv };
