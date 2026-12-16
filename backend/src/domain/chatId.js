const crypto = require('crypto');

const CHAT_ID_SYMBOLS = ['@', '#', '$'];

const RESERVED_CHAT_IDS = new Set([
  'admin',
  'administrator',
  'root',
  'support',
  'help',
  'helpdesk',
  'system',
  'moderator',
  'mod',
  'staff',
  'official',
  'security',
  'bitchat',
  'bitchathub',
  'chathub',
  'freindsflow',
  'friendsflow',
  'null',
  'undefined',
  'anonymous',
  'unknown',
  'deleted',
  'everyone',
  'here',
  'api',
  'auth',
  'me',
  'profile',
  'settings',
  'privacy',
]);

const CUSTOM_CHAT_ID_REGEX = /^[a-z0-9](?:[a-z0-9]|_(?=[a-z0-9])){2,22}[a-z0-9]$/;
const LEGACY_CHAT_ID_REGEX = /^[a-z0-9]{2,12}[@#$]\d{4,6}$/;
const PHONE_E164_REGEX = /^\+[1-9]\d{6,14}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Computes canonical 1:1 chat ID from two user UIDs.
 */
const buildDirectChatId = (uidA, uidB) => {
  if (!uidA || !uidB || typeof uidA !== 'string' || typeof uidB !== 'string') {
    throw new Error('Both participant UIDs are required');
  }
  if (uidA === uidB) {
    throw new Error('Cannot create a direct chat with yourself');
  }
  return uidA < uidB ? `${uidA}_${uidB}` : `${uidB}_${uidA}`;
};

const parseDirectChatId = (chatId) => {
  if (!chatId || typeof chatId !== 'string') return [];
  const parts = chatId.split('_').filter(Boolean);
  return parts.length === 2 ? parts : [];
};

const isDirectChatParticipant = (chatId, uid) => {
  if (!uid) return false;
  const participants = parseDirectChatId(chatId);
  return participants.includes(uid);
};

const getOtherParticipant = (chatId, uid) => {
  const participants = parseDirectChatId(chatId);
  if (!participants.includes(uid)) return null;
  return participants.find((p) => p !== uid) || null;
};

/**
 * Legacy helper preserved for backward compatibility with existing unit tests.
 */
const generateChatIdCandidate = (name, email) => {
  const base = name || (email ? email.split('@')[0] : 'user');
  const sanitized = base.toLowerCase().replace(/[^a-z0-9]/g, '').substring(0, 4) || 'user';
  const symbol = CHAT_ID_SYMBOLS[crypto.randomInt(0, CHAT_ID_SYMBOLS.length)];
  const digits = crypto.randomInt(1000, 10000);
  return `${sanitized}${symbol}${digits}`;
};

const generateUniqueChatId = async (existsFn, name, email) => {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const candidate = generateChatIdCandidate(name, email);
    const exists = await existsFn(candidate);
    if (!exists) return candidate;
  }
  const base =
    (name || (email ? email.split('@')[0] : 'user'))
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .substring(0, 4) || 'user';
  return `${base}#${crypto.randomInt(10000, 99999)}`;
};

const normalizeChatId = (raw) => {
  if (typeof raw !== 'string') return '';
  return raw.trim().toLowerCase();
};

/**
 * Validates custom ChatID format (4-24 chars, lowercase alphanumeric + single underscores, not reserved).
 */
const validateCustomChatId = (raw) => {
  const normalized = normalizeChatId(raw);
  if (!normalized) {
    return { valid: false, normalized, reason: 'ChatID is required' };
  }
  if (normalized.length < 4 || normalized.length > 24) {
    return { valid: false, normalized, reason: 'ChatID must be between 4 and 24 characters' };
  }
  if (!CUSTOM_CHAT_ID_REGEX.test(normalized)) {
    return {
      valid: false,
      normalized,
      reason: 'Use only letters, numbers, and single underscores (must start and end with a letter or number)',
    };
  }
  const rootWord = normalized.split('_')[0];
  if (RESERVED_CHAT_IDS.has(normalized) || RESERVED_CHAT_IDS.has(rootWord)) {
    return { valid: false, normalized, reason: 'This ChatID is reserved' };
  }
  return { valid: true, normalized, reason: null };
};

const isValidLookupChatId = (raw) => {
  const normalized = normalizeChatId(raw);
  if (!normalized) return false;
  return CUSTOM_CHAT_ID_REGEX.test(normalized) || LEGACY_CHAT_ID_REGEX.test(normalized);
};

/**
 * Generates readable auto ChatID candidates in the `<prefix>_<5 digits>` format (e.g. alex_73182).
 */
const generateAutoChatIdCandidate = (name, email) => {
  const rawBase = (name && name.trim().split(/\s+/)[0]) || (email ? email.split('@')[0] : 'user');
  let prefix = rawBase.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 10);
  if (prefix.length < 3 || RESERVED_CHAT_IDS.has(prefix)) {
    prefix = 'user';
  }
  const digits = crypto.randomInt(10000, 100000);
  return `${prefix}_${digits}`;
};

const generateUniqueAutoChatId = async (isTakenFn, name, email) => {
  for (let attempt = 0; attempt < 16; attempt += 1) {
    const candidate = generateAutoChatIdCandidate(name, email);
    const taken = await isTakenFn(candidate);
    if (!taken) return candidate;
  }
  const fallback = `user_${crypto.randomInt(100000, 999999)}`;
  const takenFallback = await isTakenFn(fallback);
  if (!takenFallback) return fallback;
  return `u_${crypto.randomBytes(4).toString('hex')}`;
};

const normalizeEmail = (email) => {
  if (typeof email !== 'string') return '';
  return email.trim().toLowerCase();
};

const isValidEmail = (email) => EMAIL_REGEX.test(normalizeEmail(email));

/**
 * Normalizes a phone number to E.164 (+countrycode + subscriber digits).
 */
const normalizePhone = (phone) => {
  if (typeof phone !== 'string') return '';
  const stripped = phone.trim().replace(/[\s\-().]/g, '');
  if (!stripped) return '';
  return stripped.startsWith('00') ? `+${stripped.slice(2)}` : stripped;
};

const isValidPhone = (phone) => PHONE_E164_REGEX.test(normalizePhone(phone));

const INDIAN_MOBILE_10_REGEX = /^[6-9]\d{9}$/;

/**
 * Normalizes an Indian mobile number (`9876543210`, `09876543210`, `919876543210`, `+919876543210`)
 * to 10-digit format for DiOTP SMS delivery and canonical `+91` E.164 format for storage.
 */
const normalizeIndianMobile = (raw) => {
  if (typeof raw !== 'string') {
    return { valid: false, mobile10: '', e164: '', reason: 'Mobile number is required' };
  }
  const digits = raw.trim().replace(/[^\d+]/g, '');
  let candidate = digits;
  if (candidate.startsWith('+91')) candidate = candidate.slice(3);
  else if (candidate.startsWith('0091')) candidate = candidate.slice(4);
  else if (candidate.startsWith('91') && candidate.length === 12) candidate = candidate.slice(2);
  else if (candidate.startsWith('0') && candidate.length === 11) candidate = candidate.slice(1);

  if (!INDIAN_MOBILE_10_REGEX.test(candidate)) {
    return {
      valid: false,
      mobile10: '',
      e164: '',
      reason: 'Enter a valid 10-digit Indian mobile number (with optional +91)',
    };
  }
  return { valid: true, mobile10: candidate, e164: `+91${candidate}`, reason: null };
};

const normalizeFullName = (name) => {
  if (typeof name !== 'string') return '';
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
};

/**
 * Generates bounded lowercase search tokens for Public user name lookup without downloading the users collection.
 */
const buildNameTokens = (fullName) => {
  const normalized = normalizeFullName(fullName);
  if (!normalized) return [];

  const tokens = new Set([normalized]);
  const words = normalized.split(' ').filter(Boolean);
  for (const word of words) {
    const capped = word.slice(0, 12);
    for (let len = 2; len <= capped.length; len += 1) {
      tokens.add(capped.slice(0, len));
      if (tokens.size >= 24) return [...tokens];
    }
  }
  return [...tokens];
};

const hashLookupIdentifier = (normalizedValue, secret = 'bitchathub-lookup-salt') => {
  if (!normalizedValue) return null;
  return crypto.createHmac('sha256', secret).update(normalizedValue).digest('hex');
};

module.exports = {
  RESERVED_CHAT_IDS,
  buildDirectChatId,
  parseDirectChatId,
  isDirectChatParticipant,
  getOtherParticipant,
  generateChatIdCandidate,
  generateUniqueChatId,
  normalizeChatId,
  validateCustomChatId,
  isValidLookupChatId,
  generateAutoChatIdCandidate,
  generateUniqueAutoChatId,
  normalizeEmail,
  isValidEmail,
  normalizePhone,
  isValidPhone,
  normalizeIndianMobile,
  normalizeFullName,
  buildNameTokens,
  hashLookupIdentifier,
};
