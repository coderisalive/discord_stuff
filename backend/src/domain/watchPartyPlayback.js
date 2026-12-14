const { ROOM_STATES } = require('./watchPartyStateMachine');
const { ConflictError, ValidationError } = require('./errors');

const createInitialPlaybackState = (roomId, hostId, now = Date.now()) => ({
  roomId,
  hostId,
  currentPosition: 0,
  isPlaying: false,
  playbackRate: 1,
  lastStateUpdateAt: now,
  sequenceNumber: 0,
  lastProcessedEvent: 'init',
  lastEventId: null,
  updatedAt: now,
});

const computeExpectedPosition = (state, now = Date.now()) => {
  if (!state) return 0;
  if (!state.isPlaying) return Math.max(0, Number(state.currentPosition) || 0);
  const elapsedSec = Math.max(0, (now - state.lastStateUpdateAt) / 1000);
  return Math.max(0, (Number(state.currentPosition) || 0) + elapsedSec * (state.playbackRate || 1));
};

/**
 * Applies an authoritative playback command with idempotency and sequence monotonicity.
 */
const applyPlaybackCommand = (
  state,
  roomStatus,
  { eventType, position, playbackRate, eventId, duration = null, now = Date.now() },
) => {
  if (eventId && state.lastEventId === eventId) {
    return { state, nextRoomStatus: roomStatus, duplicate: true };
  }

  const clampPosition = (pos) => {
    const val = Number(pos);
    if (!Number.isFinite(val) || val < 0) {
      throw new ValidationError('Playback position must be a non-negative number');
    }
    return duration && duration > 0 ? Math.min(val, duration) : val;
  };

  let nextRoomStatus = roomStatus;
  const next = { ...state };

  switch (eventType) {
    case 'play': {
      if (![ROOM_STATES.READY, ROOM_STATES.PAUSED, ROOM_STATES.ENDED, ROOM_STATES.PLAYING].includes(roomStatus)) {
        throw new ConflictError(`Cannot play while room is in ${roomStatus} state`);
      }
      next.currentPosition =
        position !== undefined ? clampPosition(position) : computeExpectedPosition(state, now);
      next.isPlaying = true;
      nextRoomStatus = ROOM_STATES.PLAYING;
      break;
    }

    case 'pause': {
      if (![ROOM_STATES.PLAYING, ROOM_STATES.PAUSED].includes(roomStatus)) {
        throw new ConflictError(`Cannot pause while room is in ${roomStatus} state`);
      }
      next.currentPosition =
        position !== undefined ? clampPosition(position) : computeExpectedPosition(state, now);
      next.isPlaying = false;
      nextRoomStatus = ROOM_STATES.PAUSED;
      break;
    }

    case 'seek': {
      if (![ROOM_STATES.READY, ROOM_STATES.PLAYING, ROOM_STATES.PAUSED, ROOM_STATES.ENDED].includes(roomStatus)) {
        throw new ConflictError(`Cannot seek while room is in ${roomStatus} state`);
      }
      next.currentPosition = clampPosition(position);
      if (roomStatus === ROOM_STATES.ENDED) {
        nextRoomStatus = next.isPlaying ? ROOM_STATES.PLAYING : ROOM_STATES.PAUSED;
      }
      break;
    }

    case 'rate': {
      const rate = Number(playbackRate);
      if (!Number.isFinite(rate) || rate < 0.25 || rate > 4) {
        throw new ValidationError('Playback rate must be between 0.25 and 4.0');
      }
      next.currentPosition =
        position !== undefined ? clampPosition(position) : computeExpectedPosition(state, now);
      next.playbackRate = rate;
      break;
    }

    case 'ended': {
      next.currentPosition = duration && duration > 0 ? duration : computeExpectedPosition(state, now);
      next.isPlaying = false;
      nextRoomStatus = ROOM_STATES.ENDED;
      break;
    }

    default:
      throw new ValidationError(`Unsupported playback event: ${eventType}`);
  }

  next.lastStateUpdateAt = now;
  next.updatedAt = now;
  next.sequenceNumber = (state.sequenceNumber || 0) + 1;
  next.lastProcessedEvent = eventType;
  next.lastEventId = eventId || null;

  return { state: next, nextRoomStatus, duplicate: false };
};

module.exports = {
  createInitialPlaybackState,
  computeExpectedPosition,
  applyPlaybackCommand,
};
