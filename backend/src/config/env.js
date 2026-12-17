const crypto = require('crypto');
const path = require('path');
const dotenv = require('dotenv');
const { z } = require('zod');

dotenv.config();

const DEFAULT_CORS_PATTERNS = [
  '^http://localhost:\\d+$',
  '^http://127\\.0\\.0\\.1:\\d+$',
  '^https://friendsflow\\.vercel\\.app$',
  '^https://friendsflow-.*\\.vercel\\.app$',
  '^https://friendsflow\\.onrender\\.com$',
  '^https://freindsflow\\.vercel\\.app$',
  '^https://freindsflow-.*\\.vercel\\.app$',
  '^https://freindsflow\\.onrender\\.com$',
  '^https://bit-chathub\\.vercel\\.app$',
  '^https://friendsflow\\.vercel\\.app$',
  '^https://friendsflow-.*\\.vercel\\.app$',
  '^https://friendsflow\\.onrender\\.com$',
  '^https://freindsflow\\.vercel\\.app$',
  '^https://freindsflow-.*\\.vercel\\.app$',
  '^https://freindsflow\\.onrender\\.com$',
  '^https://bit-chathub-.*\\.vercel\\.app$',
  '^https://bit-chathub\\.onrender\\.com$',
];

const emptyToUndefined = (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val);

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5001),
  CORS_ORIGINS: z.preprocess(emptyToUndefined, z.string().optional()),
  FIREBASE_SERVICE_ACCOUNT: z.preprocess(emptyToUndefined, z.string().optional()),
  FIREBASE_DATABASE_URL: z.preprocess(emptyToUndefined, z.string().url().optional()),
  FIREBASE_API_KEY: z.preprocess(emptyToUndefined, z.string().optional()),
  IMAGEKIT_PUBLIC_KEY: z.preprocess(emptyToUndefined, z.string().optional()),
  IMAGEKIT_PRIVATE_KEY: z.preprocess(emptyToUndefined, z.string().optional()),
  IMAGEKIT_URL_ENDPOINT: z.preprocess(emptyToUndefined, z.string().optional()),
  REDIS_URL: z.preprocess(emptyToUndefined, z.string().optional()),
  UPLOAD_MAX_BYTES: z.coerce.number().int().positive().default(5 * 1024 * 1024),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(15 * 60 * 1000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(300),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(20),
  SEARCH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(60),
  UPLOAD_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(30),
  GAME_TTL_MS: z.coerce.number().int().positive().default(2 * 60 * 60 * 1000),
  MOVIE_STORAGE_DIR: z.preprocess(
    emptyToUndefined,
    z.string().default(path.resolve(__dirname, '../../storage/movies')),
  ),
  MOVIE_MAX_BYTES: z.coerce.number().int().positive().default(2 * 1024 * 1024 * 1024),
  MOVIE_CHUNK_MAX_BYTES: z.coerce.number().int().positive().default(10 * 1024 * 1024),
  MOVIE_TTL_MS: z.coerce.number().int().positive().default(24 * 60 * 60 * 1000),
  MOVIE_DOWNLOAD_SECRET: z.preprocess(emptyToUndefined, z.string().min(16).optional()),
  LOOKUP_HMAC_SECRET: z.preprocess(emptyToUndefined, z.string().min(16).optional()),
  OTP_HMAC_SECRET: z.preprocess(emptyToUndefined, z.string().min(16).optional()),
  FFPROBE_PATH: z.preprocess(emptyToUndefined, z.string().optional()),
  BREVO_API_KEY: z.preprocess(emptyToUndefined, z.string().optional()),
  BREVO_SENDER_EMAIL: z.preprocess(emptyToUndefined, z.string().email().optional()),
  BREVO_SENDER_NAME: z.preprocess(emptyToUndefined, z.string().default('FriendsFlow')),
  BREVO_SMS_SENDER: z.preprocess(emptyToUndefined, z.string().max(15).default('FriendsFlow')),
  DIOTP_API_KEY: z.preprocess(emptyToUndefined, z.string().optional()),
  DIOTP_BASE_URL: z.preprocess(
    emptyToUndefined,
    z.string().url().default('https://api-diotp.diorbit.com/v1'),
  ),
  OTP_TTL_MS: z.coerce.number().int().positive().default(15 * 60 * 1000),
  OTP_COOLDOWN_MS: z.coerce.number().int().positive().default(60 * 1000),
  OTP_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(5),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
});

const parseEnv = (rawEnv = process.env) => {
  const parsed = envSchema.parse(rawEnv);

  const corsAllowedOrigins = parsed.CORS_ORIGINS
    ? parsed.CORS_ORIGINS.split(',')
        .map((origin) => origin.trim())
        .filter(Boolean)
    : [];

  const ephemeralSecret = () => crypto.randomBytes(32).toString('hex');
  const movieDownloadSecret = parsed.MOVIE_DOWNLOAD_SECRET || ephemeralSecret();
  return {
    ...parsed,
    MOVIE_DOWNLOAD_SECRET: movieDownloadSecret,
    LOOKUP_HMAC_SECRET: parsed.LOOKUP_HMAC_SECRET || movieDownloadSecret,
    OTP_HMAC_SECRET: parsed.OTP_HMAC_SECRET || movieDownloadSecret,
    corsAllowedOrigins,
    corsAllowedPatterns: DEFAULT_CORS_PATTERNS.map((pattern) => new RegExp(pattern)),
  };
};

const env = parseEnv();

module.exports = { env, parseEnv };
