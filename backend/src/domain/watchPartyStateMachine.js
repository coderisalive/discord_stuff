const crypto = require('crypto');
const { ConflictError } = require('./errors');

const ROOM_STATES = {
  CREATED: 'CREATED',
  UPLOADING: 'UPLOADING',
  AVAILABLE: 'AVAILABLE',
  DOWNLOADING: 'DOWNLOADING',
  WAITING_FOR_READY: 'WAITING_FOR_READY',
  READY: 'READY',
  PLAYING: 'PLAYING',
  PAUSED: 'PAUSED',
  ENDED: 'ENDED',
  CLOSED: 'CLOSED',
};

const ALLOWED_TRANSITIONS = {
  [ROOM_STATES.CREATED]: [ROOM_STATES.UPLOADING, ROOM_STATES.AVAILABLE, ROOM_STATES.CLOSED],
  [ROOM_STATES.UPLOADING]: [ROOM_STATES.AVAILABLE, ROOM_STATES.CREATED, ROOM_STATES.CLOSED],
  [ROOM_STATES.AVAILABLE]: [
    ROOM_STATES.DOWNLOADING,
    ROOM_STATES.WAITING_FOR_READY,
    ROOM_STATES.READY,
    ROOM_STATES.CLOSED,
  ],
  [ROOM_STATES.DOWNLOADING]: [
    ROOM_STATES.WAITING_FOR_READY,
    ROOM_STATES.READY,
    ROOM_STATES.AVAILABLE,
    ROOM_STATES.CLOSED,
  ],
  [ROOM_STATES.WAITING_FOR_READY]: [
    ROOM_STATES.READY,
    ROOM_STATES.DOWNLOADING,
    ROOM_STATES.CLOSED,
  ],
  [ROOM_STATES.READY]: [
    ROOM_STATES.PLAYING,
    ROOM_STATES.DOWNLOADING,
    ROOM_STATES.WAITING_FOR_READY,
    ROOM_STATES.CLOSED,
  ],
  [ROOM_STATES.PLAYING]: [
    ROOM_STATES.PAUSED,
    ROOM_STATES.ENDED,
    ROOM_STATES.WAITING_FOR_READY,
    ROOM_STATES.CLOSED,
  ],
  [ROOM_STATES.PAUSED]: [
    ROOM_STATES.PLAYING,
    ROOM_STATES.ENDED,
    ROOM_STATES.WAITING_FOR_READY,
    ROOM_STATES.CLOSED,
  ],
  [ROOM_STATES.ENDED]: [ROOM_STATES.PLAYING, ROOM_STATES.READY, ROOM_STATES.CLOSED],
  [ROOM_STATES.CLOSED]: [],
};

const canTransition = (fromState, toState) => {
  if (fromState === toState) return true;
  const allowed = ALLOWED_TRANSITIONS[fromState];
  return Array.isArray(allowed) && allowed.includes(toState);
};

const assertTransition = (fromState, toState) => {
  if (!canTransition(fromState, toState)) {
    throw new ConflictError(`Invalid watch party room state transition: ${fromState} -> ${toState}`);
  }
};

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const generateRoomCode = () => {
  let code = 'WP-';
  for (let i = 0; i < 6; i += 1) {
    code += ROOM_CODE_ALPHABET[crypto.randomInt(0, ROOM_CODE_ALPHABET.length)];
  }
  return code;
};

/**
 * Computes the target room state based on participant verification & ready flags.
 */
const derivePrePlaybackRoomState = (room, participants) => {
  if (!room.movieId) return ROOM_STATES.CREATED;
  if (room.status === ROOM_STATES.CLOSED || room.status === ROOM_STATES.ENDED) {
    return room.status;
  }

  const active = (participants || []).filter((p) => p.connected !== false);
  if (active.length === 0) return ROOM_STATES.AVAILABLE;

  const anyDownloading = active.some((p) => p.downloadStatus === 'downloading');
  const allVerified = active.every((p) => p.verified === true);
  const allReady = active.every((p) => p.verified === true && p.ready === true);

  if (allReady && active.length >= 1) {
    // Allow READY once host (+ any joined participants) have verified and clicked Ready Together
    return [ROOM_STATES.PLAYING, ROOM_STATES.PAUSED].includes(room.status)
      ? room.status
      : ROOM_STATES.READY;
  }
  if (anyDownloading) return ROOM_STATES.DOWNLOADING;
  if (allVerified) return ROOM_STATES.WAITING_FOR_READY;
  return ROOM_STATES.AVAILABLE;
};

module.exports = {
  ROOM_STATES,
  ALLOWED_TRANSITIONS,
  canTransition,
  assertTransition,
  generateRoomCode,
  derivePrePlaybackRoomState,
};
