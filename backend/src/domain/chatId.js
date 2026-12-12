const crypto = require('crypto');

const CHAT_ID_SYMBOLS = ['@', '#', '$'];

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

/**
 * Extracts both participant UIDs from a direct chat ID formatted as `${uid1}_${uid2}`.
 * Note: Firebase UIDs are alphanumeric without underscores, while legacy/test IDs use 2 segments.
 */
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
 * Generates a readable Chat ID candidate: <4 chars><symbol><4 digits>.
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
  const base = (name || (email ? email.split('@')[0] : 'user'))
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .substring(0, 4) || 'user';
  return `${base}#${crypto.randomInt(10000, 99999)}`;
};

module.exports = {
  buildDirectChatId,
  parseDirectChatId,
  isDirectChatParticipant,
  getOtherParticipant,
  generateChatIdCandidate,
  generateUniqueChatId,
};
