const fs = require('fs');
const admin = require('firebase-admin');
const { env } = require('../config/env');
const { logger } = require('./logger');

let serviceAccount = null;
let isConfigured = false;

const loadServiceAccount = () => {
  if (
    env.FIREBASE_SERVICE_ACCOUNT &&
    env.FIREBASE_SERVICE_ACCOUNT !== 'PASTE_YOUR_SERVICE_ACCOUNT_JSON_HERE'
  ) {
    let rawJson = env.FIREBASE_SERVICE_ACCOUNT.trim();
    if (
      (rawJson.startsWith("'") && rawJson.endsWith("'")) ||
      (rawJson.startsWith('"') && rawJson.endsWith('"'))
    ) {
      rawJson = rawJson.substring(1, rawJson.length - 1);
    }
    if (!rawJson.startsWith('{') && fs.existsSync(rawJson)) {
      return JSON.parse(fs.readFileSync(rawJson, 'utf8'));
    }
    return JSON.parse(rawJson);
  }

  for (const candidatePath of [
    require('path').resolve(__dirname, '../../firebase-service-account.json'),
    '/etc/secrets/firebase-service-account.json',
  ]) {
    if (fs.existsSync(candidatePath)) {
      return JSON.parse(fs.readFileSync(candidatePath, 'utf8'));
    }
  }

  return null;
};

try {
  serviceAccount = loadServiceAccount();
  if (serviceAccount) {
    isConfigured = true;
  } else {
    logger.warn('Firebase Admin credentials not configured; Firebase-backed operations will reject.');
  }
} catch (err) {
  logger.error('Failed to parse FIREBASE_SERVICE_ACCOUNT', { error: err });
  isConfigured = false;
}

if (isConfigured && admin.apps.length === 0) {
  try {
    const appConfig = {
      credential: admin.credential.cert(serviceAccount),
      ...(env.FIREBASE_DATABASE_URL ? { databaseURL: env.FIREBASE_DATABASE_URL } : {}),
    };
    admin.initializeApp(appConfig);
    logger.info('Firebase Admin initialized successfully');
  } catch (err) {
    logger.error('Firebase Admin initialization failed', { error: err });
    isConfigured = false;
  }
}

const getFirestore = () => (isConfigured ? admin.firestore() : null);
const getAuth = () => (isConfigured ? admin.auth() : null);
const getRtdb = () => (isConfigured && env.FIREBASE_DATABASE_URL ? admin.database() : null);
const isFirebaseConfigured = () => isConfigured;

module.exports = {
  admin,
  getFirestore,
  getAuth,
  getRtdb,
  isFirebaseConfigured,
};
