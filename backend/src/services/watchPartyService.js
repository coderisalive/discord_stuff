const { v4: uuidv4 } = require('uuid');
const {
  ROOM_STATES,
  assertTransition,
  generateRoomCode,
  derivePrePlaybackRoomState,
} = require('../domain/watchPartyStateMachine');
const {
  createInitialPlaybackState,
  computeExpectedPosition,
  applyPlaybackCommand,
} = require('../domain/watchPartyPlayback');
const {
  ConflictError,
  ForbiddenError,
  NotFoundError,
} = require('../domain/errors');

const createWatchPartyService = ({
  watchPartyRepository,
  movieRepository,
  movieStorage,
  userRepository,
  roomTtlMs = 24 * 60 * 60 * 1000,
  logger,
}) => {
  // Active runtime cache: roomId -> { room, movie, participants: Map<uid, obj>, playback }
  const runtimeRooms = new Map();

  const hydrateRoom = async (roomId) => {
    if (runtimeRooms.has(roomId)) {
      return runtimeRooms.get(roomId);
    }

    const room = await watchPartyRepository.findRoomById(roomId);
    if (!room) throw new NotFoundError('Watch party room not found');

    const participantsList = await watchPartyRepository.listParticipants(roomId);
    const participants = new Map(participantsList.map((p) => [p.userId, p]));
    const movie = room.movieId ? await movieRepository.findById(room.movieId) : null;
    const playback = room.playbackState || createInitialPlaybackState(roomId, room.hostId);

    const entry = {
      room,
      movie: movie ? (({ storageReference: _s, ...rest }) => rest)(movie) : null,
      participants,
      playback,
    };
    runtimeRooms.set(roomId, entry);
    return entry;
  };

  const buildSnapshot = (entry, now = Date.now()) => {
    const expectedPosition = computeExpectedPosition(entry.playback, now);
    return {
      room: entry.room,
      movie: entry.movie,
      participants: [...entry.participants.values()],
      playback: {
        ...entry.playback,
        expectedPosition,
      },
      serverTime: now,
    };
  };

  const checkpointRoom = async (entry) => {
    await watchPartyRepository.updateRoom(entry.room.roomId, {
      status: entry.room.status,
      movieId: entry.room.movieId || null,
      participants: entry.room.participants,
      playbackState: entry.playback,
      updatedAt: Date.now(),
    });
  };

  return {
    createRoom: async (hostUid, { title, maxParticipants = 2 } = {}) => {
      const hostUser = await userRepository.findByUid(hostUid);
      const now = Date.now();
      const roomId = `wp_${uuidv4()}`;
      const roomCode = generateRoomCode();

      const room = {
        roomId,
        roomCode,
        hostId: hostUid,
        movieId: null,
        title: title || `${hostUser?.name || 'Host'}'s Watch Party`,
        status: ROOM_STATES.CREATED,
        participants: [hostUid],
        maxParticipants,
        createdAt: now,
        updatedAt: now,
        expiresAt: now + roomTtlMs,
      };

      const hostParticipant = {
        userId: hostUid,
        roomId,
        name: hostUser?.name || 'Host',
        avatar: hostUser?.avatar || '',
        isHost: true,
        downloadStatus: 'idle',
        downloadProgress: 0,
        verified: false,
        ready: false,
        connected: true,
        joinedAt: now,
        updatedAt: now,
      };

      const playback = createInitialPlaybackState(roomId, hostUid, now);
      room.playbackState = playback;

      await watchPartyRepository.createRoom(room, hostParticipant);

      const entry = {
        room,
        movie: null,
        participants: new Map([[hostUid, hostParticipant]]),
        playback,
      };
      runtimeRooms.set(roomId, entry);

      return buildSnapshot(entry, now);
    },

    joinRoom: async (uid, { roomId, roomCode }) => {
      let targetRoomId = roomId;
      if (!targetRoomId && roomCode) {
        const found = await watchPartyRepository.findRoomByCode(roomCode.trim().toUpperCase());
        if (!found) throw new NotFoundError('No watch party found for this room code');
        targetRoomId = found.roomId;
      }

      const entry = await hydrateRoom(targetRoomId);
      if (entry.room.status === ROOM_STATES.CLOSED) {
        throw new ConflictError('This watch party room has been closed');
      }
      if (Date.now() > entry.room.expiresAt) {
        throw new ConflictError('This watch party room has expired');
      }

      const alreadyParticipant = entry.participants.has(uid);
      if (!alreadyParticipant && entry.participants.size >= (entry.room.maxParticipants || 2)) {
        throw new ConflictError('Watch party room is full');
      }

      const userProfile = await userRepository.findByUid(uid);
      const now = Date.now();

      if (!alreadyParticipant) {
        const participant = {
          userId: uid,
          roomId: entry.room.roomId,
          name: userProfile?.name || 'Participant',
          avatar: userProfile?.avatar || '',
          isHost: uid === entry.room.hostId,
          downloadStatus: 'idle',
          downloadProgress: 0,
          verified: false,
          ready: false,
          connected: true,
          joinedAt: now,
          updatedAt: now,
        };
        entry.participants.set(uid, participant);
        if (!entry.room.participants.includes(uid)) {
          entry.room.participants = [...entry.room.participants, uid];
        }
        await watchPartyRepository.upsertParticipant(entry.room.roomId, uid, participant);
        await checkpointRoom(entry);
      } else {
        const existing = entry.participants.get(uid);
        existing.connected = true;
        existing.updatedAt = now;
        await watchPartyRepository.upsertParticipant(entry.room.roomId, uid, {
          connected: true,
          updatedAt: now,
        });
      }

      return buildSnapshot(entry, now);
    },

    getRoomState: async (uid, roomId) => {
      const entry = await hydrateRoom(roomId);
      if (!entry.participants.has(uid)) {
        throw new ForbiddenError('You are not a member of this watch party room');
      }
      return buildSnapshot(entry);
    },

    assertMember: async (roomId, uid) => {
      const entry = await hydrateRoom(roomId);
      if (!entry.participants.has(uid)) {
        throw new ForbiddenError('You are not a member of this watch party room');
      }
      return entry.room;
    },

    assertHost: async (roomId, uid) => {
      const entry = await hydrateRoom(roomId);
      if (entry.room.hostId !== uid) {
        throw new ForbiddenError('Only the watch party host can perform this action');
      }
      return entry.room;
    },

    markRoomUploading: async (roomId, hostUid) => {
      const entry = await hydrateRoom(roomId);
      if (entry.room.hostId !== hostUid) {
        throw new ForbiddenError('Only the host can upload a movie');
      }
      assertTransition(entry.room.status, ROOM_STATES.UPLOADING);
      entry.room.status = ROOM_STATES.UPLOADING;
      await checkpointRoom(entry);
      return buildSnapshot(entry);
    },

    revertUploadingToCreated: async (roomId, hostUid) => {
      const entry = await hydrateRoom(roomId);
      if (entry.room.hostId !== hostUid) return null;
      if (entry.room.status === ROOM_STATES.UPLOADING) {
        entry.room.status = ROOM_STATES.CREATED;
        await checkpointRoom(entry);
      }
      return buildSnapshot(entry);
    },

    attachMovieToRoom: async (roomId, hostUid, publicMovie) => {
      const entry = await hydrateRoom(roomId);
      if (entry.room.hostId !== hostUid) {
        throw new ForbiddenError('Only the host can attach a movie');
      }
      assertTransition(entry.room.status, ROOM_STATES.AVAILABLE);
      entry.room.movieId = publicMovie.movieId;
      entry.room.status = ROOM_STATES.AVAILABLE;
      entry.movie = publicMovie;

      // Host already possesses the original uploaded file locally
      const hostParticipant = entry.participants.get(hostUid);
      if (hostParticipant) {
        hostParticipant.downloadStatus = 'verified';
        hostParticipant.downloadProgress = 100;
        hostParticipant.verified = true;
        hostParticipant.updatedAt = Date.now();
        await watchPartyRepository.upsertParticipant(roomId, hostUid, hostParticipant);
      }

      await checkpointRoom(entry);
      return buildSnapshot(entry);
    },

    updateDownloadProgress: async (uid, roomId, { status, progress, bytesPerSecond }) => {
      const entry = await hydrateRoom(roomId);
      const participant = entry.participants.get(uid);
      if (!participant) throw new ForbiddenError('Not a member of this watch party room');

      const now = Date.now();
      participant.downloadStatus = status;
      participant.downloadProgress = Math.min(100, Math.max(0, progress));
      participant.bytesPerSecond = bytesPerSecond || 0;
      if (status === 'verified') {
        participant.verified = true;
      } else if (status === 'error' || status === 'idle') {
        participant.verified = false;
        participant.ready = false;
      }
      participant.updatedAt = now;

      const derivedState = derivePrePlaybackRoomState(entry.room, [...entry.participants.values()]);
      if (
        derivedState !== entry.room.status &&
        ![ROOM_STATES.PLAYING, ROOM_STATES.PAUSED, ROOM_STATES.ENDED, ROOM_STATES.CLOSED].includes(
          entry.room.status,
        )
      ) {
        entry.room.status = derivedState;
      }

      if (status === 'verified' || status === 'error') {
        await watchPartyRepository.upsertParticipant(roomId, uid, participant);
        await checkpointRoom(entry);
      }

      return buildSnapshot(entry, now);
    },

    setParticipantReady: async (uid, roomId, { verified, ready }) => {
      const entry = await hydrateRoom(roomId);
      const participant = entry.participants.get(uid);
      if (!participant) throw new ForbiddenError('Not a member of this watch party room');

      if (ready && !verified) {
        throw new ConflictError('Movie file must pass SHA-256 verification before marking ready');
      }

      const now = Date.now();
      participant.verified = Boolean(verified);
      participant.downloadStatus = verified ? 'verified' : participant.downloadStatus;
      participant.downloadProgress = verified ? 100 : participant.downloadProgress;
      participant.ready = Boolean(ready && verified);
      participant.updatedAt = now;

      await watchPartyRepository.upsertParticipant(roomId, uid, participant);

      const nextStatus = derivePrePlaybackRoomState(entry.room, [...entry.participants.values()]);
      entry.room.status = nextStatus;
      await checkpointRoom(entry);

      return buildSnapshot(entry, now);
    },

    handlePlaybackCommand: async (uid, roomId, command) => {
      const entry = await hydrateRoom(roomId);
      if (entry.room.hostId !== uid) {
        throw new ForbiddenError('Only the host controls watch party playback');
      }

      const result = applyPlaybackCommand(entry.playback, entry.room.status, {
        ...command,
        duration: entry.movie?.duration || null,
      });

      if (result.duplicate) {
        return { snapshot: buildSnapshot(entry), duplicate: true };
      }

      assertTransition(entry.room.status, result.nextRoomStatus);
      entry.playback = result.state;
      entry.room.status = result.nextRoomStatus;
      await checkpointRoom(entry);

      return { snapshot: buildSnapshot(entry), duplicate: false };
    },

    leaveRoom: async (uid, roomId) => {
      const entry = await hydrateRoom(roomId);
      if (!entry.participants.has(uid)) {
        return { snapshot: buildSnapshot(entry), closed: false };
      }

      if (uid === entry.room.hostId) {
        return { snapshot: await (async () => {
          entry.room.status = ROOM_STATES.CLOSED;
          entry.playback.isPlaying = false;
          await checkpointRoom(entry);
          return buildSnapshot(entry);
        })(), closed: true };
      }

      entry.participants.delete(uid);
      entry.room.participants = entry.room.participants.filter((id) => id !== uid);
      await watchPartyRepository.removeParticipant(roomId, uid);

      if (entry.room.status === ROOM_STATES.PLAYING) {
        const paused = applyPlaybackCommand(entry.playback, entry.room.status, {
          eventType: 'pause',
        });
        entry.playback = paused.state;
        entry.room.status = ROOM_STATES.PAUSED;
      }

      await checkpointRoom(entry);
      return { snapshot: buildSnapshot(entry), closed: false };
    },

    handleSocketDisconnect: async (uid) => {
      const affected = [];
      for (const entry of runtimeRooms.values()) {
        const p = entry.participants.get(uid);
        if (!p || entry.room.status === ROOM_STATES.CLOSED) continue;
        p.connected = false;
        p.updatedAt = Date.now();
        await watchPartyRepository.upsertParticipant(entry.room.roomId, uid, {
          connected: false,
          updatedAt: p.updatedAt,
        });

        if (entry.room.status === ROOM_STATES.PLAYING) {
          const paused = applyPlaybackCommand(entry.playback, entry.room.status, {
            eventType: 'pause',
          });
          entry.playback = paused.state;
          entry.room.status = ROOM_STATES.PAUSED;
          await checkpointRoom(entry);
        }

        affected.push(buildSnapshot(entry));
      }
      return affected;
    },

    closeRoom: async (uid, roomId) => {
      const entry = await hydrateRoom(roomId);
      if (entry.room.hostId !== uid) {
        throw new ForbiddenError('Only the host can close the watch party');
      }

      entry.room.status = ROOM_STATES.CLOSED;
      entry.playback.isPlaying = false;
      await checkpointRoom(entry);

      if (entry.room.movieId && movieRepository && movieStorage) {
        try {
          const movie = await movieRepository.findById(entry.room.movieId);
          if (movie) {
            await movieStorage.deleteMovieFile(movie.storageReference);
            await movieRepository.deleteById(movie.movieId);
          }
        } catch (err) {
          logger?.warn('Failed to delete watch party movie on room close', {
            roomId,
            error: err,
          });
        }
      }

      const snap = buildSnapshot(entry);
      runtimeRooms.delete(roomId);
      return snap;
    },

    getPlayingRoomSyncSnapshots: () => {
      const now = Date.now();
      const snapshots = [];
      for (const entry of runtimeRooms.values()) {
        if (entry.room.status === ROOM_STATES.PLAYING && entry.playback.isPlaying) {
          snapshots.push({
            roomId: entry.room.roomId,
            expectedPosition: computeExpectedPosition(entry.playback, now),
            isPlaying: true,
            playbackRate: entry.playback.playbackRate,
            sequenceNumber: entry.playback.sequenceNumber,
            serverTime: now,
          });
        }
      }
      return snapshots;
    },
  };
};

module.exports = { createWatchPartyService };
