import { describe, it, expect, afterEach } from 'vitest';
import http from 'http';
import { io as createClient } from 'socket.io-client';
import { createSocketServer } from '../../src/realtime/socketServer';
import { createWatchPartyService } from '../../src/services/watchPartyService';
import { createScreenShareService } from '../../src/services/screenShareService';

const createRealtimeHarness = async () => {
  const users = new Map([
    ['host1', { uid: 'host1', name: 'Host', avatar: '' }],
    ['guest1', { uid: 'guest1', name: 'Guest', avatar: '' }],
  ]);
  const rooms = new Map();
  const participants = new Map();
  const movies = new Map([
    ['mov1', { movieId: 'mov1', duration: 600, sha256: 'abc', storageReference: 'mov1.mp4' }],
  ]);

  const userRepository = { findByUid: async (uid) => users.get(uid) || null };
  const movieRepository = { findById: async (id) => movies.get(id) || null };
  const watchPartyRepository = {
    createRoom: async (room, hostP) => {
      rooms.set(room.roomId, room);
      participants.set(room.roomId, new Map([[hostP.userId, hostP]]));
      return room;
    },
    findRoomById: async (id) => rooms.get(id) || null,
    findRoomByCode: async (code) => [...rooms.values()].find((r) => r.roomCode === code) || null,
    updateRoom: async (id, updates) => {
      if (rooms.has(id)) rooms.set(id, { ...rooms.get(id), ...updates });
    },
    upsertParticipant: async (roomId, uid, data) => {
      if (!participants.has(roomId)) participants.set(roomId, new Map());
      const map = participants.get(roomId);
      map.set(uid, { ...(map.get(uid) || {}), ...data });
    },
    listParticipants: async (roomId) => [...(participants.get(roomId)?.values() || [])],
    removeParticipant: async (roomId, uid) => participants.get(roomId)?.delete(uid),
  };

  const mockAuth = {
    verifyIdToken: async (token) => {
      if (token === 'host-token') return { uid: 'host1', name: 'Host' };
      if (token === 'guest-token') return { uid: 'guest1', name: 'Guest' };
      throw new Error('Unauthorized');
    },
  };

  const watchPartyService = createWatchPartyService({
    watchPartyRepository,
    movieRepository,
    userRepository,
  });
  const screenShareService = createScreenShareService({ userRepository });

  const server = http.createServer();
  const { io } = createSocketServer({
    httpServer: server,
    corsOriginCheck: (_origin, cb) => cb(null, true),
    getAuth: () => mockAuth,
    services: {
      chatService: {},
      groupService: {},
      userService: {},
      gameService: {},
      watchPartyService,
      screenShareService,
    },
    repositories: { chatRepository: {}, userRepository },
  });

  await new Promise((res) => server.listen(0, '127.0.0.1', res));
  const { port } = server.address();
  return {
    server,
    io,
    url: `http://127.0.0.1:${port}`,
    watchPartyService,
  };
};

describe('Watch Party & Live Screen Sharing Socket.IO Integration', () => {
  const cleanups = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()();
    }
  });

  it('synchronizes Watch Party play, pause, seek, deduplicates events, and pauses on disconnect', async () => {
    const env = await createRealtimeHarness();
    cleanups.push(() => new Promise((res) => env.io.close(() => env.server.close(res))));

    const host = createClient(env.url, { auth: { token: 'host-token' }, reconnection: false });
    const guest = createClient(env.url, { auth: { token: 'guest-token' }, reconnection: false });
    cleanups.push(async () => { host.close(); guest.close(); });

    await Promise.all([
      new Promise((res) => host.on('connect', res)),
      new Promise((res) => guest.on('connect', res)),
    ]);

    const created = await new Promise((res) => host.emit('movie:room:create', { title: 'Sync Test' }, res));
    expect(created.ok).toBe(true);
    const { roomId, roomCode } = created.room;

    const joined = await new Promise((res) => guest.emit('movie:room:join', { roomCode }, res));
    expect(joined.ok).toBe(true);

    // Simulate movie attachment
    await env.watchPartyService.markRoomUploading(roomId, 'host1');
    await env.watchPartyService.attachMovieToRoom(roomId, 'host1', {
      movieId: 'mov1',
      duration: 600,
      sha256: 'abc',
    });

    // Cannot play before both verified and ready
    const prematurePlay = await new Promise((res) =>
      host.emit('movie:play', { roomId, position: 0, eventId: 'e0' }, res),
    );
    expect(prematurePlay.ok).toBe(false);

    // Guest downloads, verifies, and both mark Ready Together
    await new Promise((res) =>
      guest.emit('movie:download:progress', { roomId, status: 'downloading', progress: 50 }, res),
    );
    await new Promise((res) =>
      guest.emit('movie:ready', { roomId, verified: true, ready: true }, res),
    );
    const readyState = await new Promise((res) =>
      host.emit('movie:ready', { roomId, verified: true, ready: true }, res),
    );
    expect(readyState.room.status).toBe('READY');

    // Guest cannot control playback (host only)
    const guestPlayAttempt = await new Promise((res) =>
      guest.emit('movie:play', { roomId, position: 0, eventId: 'e-guest' }, res),
    );
    expect(guestPlayAttempt.ok).toBe(false);

    // Host plays at 10s, guest receives movie:state
    const guestStates = [];
    guest.on('movie:state', (s) => guestStates.push(s));

    const playAck = await new Promise((res) =>
      host.emit('movie:play', { roomId, position: 10, eventId: 'e-play-1' }, res),
    );
    expect(playAck.ok).toBe(true);
    expect(playAck.room.status).toBe('PLAYING');
    expect(playAck.playback.currentPosition).toBe(10);

    // Duplicate eventId is idempotent
    const dupAck = await new Promise((res) =>
      host.emit('movie:play', { roomId, position: 10, eventId: 'e-play-1' }, res),
    );
    expect(dupAck.duplicate).toBe(true);
    expect(dupAck.playback.sequenceNumber).toBe(playAck.playback.sequenceNumber);

    // Seek & Pause
    const seekAck = await new Promise((res) =>
      host.emit('movie:seek', { roomId, position: 155, eventId: 'e-seek-1' }, res),
    );
    expect(seekAck.playback.currentPosition).toBe(155);

    const pauseAck = await new Promise((res) =>
      host.emit('movie:pause', { roomId, position: 156, eventId: 'e-pause-1' }, res),
    );
    expect(pauseAck.room.status).toBe('PAUSED');

    // Resume then simulate network disconnection -> auto-pauses
    await new Promise((res) =>
      host.emit('movie:play', { roomId, position: 156, eventId: 'e-play-2' }, res),
    );
    guest.disconnect();
    await new Promise((res) => setTimeout(res, 80));

    const afterDisconnect = await new Promise((res) =>
      host.emit('movie:sync:request', { roomId }, res),
    );
    expect(afterDisconnect.room.status).toBe('PAUSED');
    expect(guestStates.length).toBeGreaterThanOrEqual(2);
  });

  it('exchanges WebRTC screen share offers, answers, ICE candidates, media toggles, and departure', async () => {
    const env = await createRealtimeHarness();
    cleanups.push(() => new Promise((res) => env.io.close(() => env.server.close(res))));

    const presenter = createClient(env.url, { auth: { token: 'host-token' }, reconnection: false });
    const viewer = createClient(env.url, { auth: { token: 'guest-token' }, reconnection: false });
    cleanups.push(async () => { presenter.close(); viewer.close(); });

    await Promise.all([
      new Promise((res) => presenter.on('connect', res)),
      new Promise((res) => viewer.on('connect', res)),
    ]);

    const roomId = 'screen-room-1';
    const joinP = await new Promise((res) => presenter.emit('screen:join', { roomId }, res));
    const joinV = await new Promise((res) => viewer.emit('screen:join', { roomId }, res));
    expect(joinP.ok).toBe(true);
    expect(joinV.participants).toHaveLength(2);

    const offerPromise = new Promise((res) => viewer.once('screen:offer', res));
    presenter.emit('screen:offer', { roomId, to: 'guest1', offer: { type: 'offer', sdp: 'v=0...' } });
    const receivedOffer = await offerPromise;
    expect(receivedOffer.from).toBe('host1');
    expect(receivedOffer.offer.sdp).toBe('v=0...');

    const answerPromise = new Promise((res) => presenter.once('screen:answer', res));
    viewer.emit('screen:answer', { roomId, to: 'host1', answer: { type: 'answer', sdp: 'v=0...' } });
    const receivedAnswer = await answerPromise;
    expect(receivedAnswer.from).toBe('guest1');

    const icePromise = new Promise((res) => viewer.once('screen:ice-candidate', res));
    presenter.emit('screen:ice-candidate', { roomId, to: 'guest1', candidate: { candidate: 'cand:1' } });
    const receivedIce = await icePromise;
    expect(receivedIce.candidate.candidate).toBe('cand:1');

    const stopPromise = new Promise((res) => viewer.once('screen:stop', res));
    presenter.emit('screen:stop', { roomId });
    const stopped = await stopPromise;
    expect(stopped.from).toBe('host1');

    const leftPromise = new Promise((res) => presenter.once('screen:participant-left', res));
    viewer.emit('screen:leave', { roomId });
    const left = await leftPromise;
    expect(left.uid).toBe('guest1');
  });

  it('enforces scoped screen-share room authorization and active call signaling checks', async () => {
    const userRepository = {
      findByUid: async (uid) => ({ uid, name: uid, accountVisibility: 'public' }),
    };
    const blockedBetween = new Set(['guest1_host1']);
    const privacyService = {
      canUsersInteract: async (a, b) => {
        const key = a < b ? `${a}_${b}` : `${b}_${a}`;
        if (blockedBetween.has(key)) throw new Error('Blocked');
        return { allowed: true };
      },
    };
    const groupRepository = {
      findById: async (gid) => (gid === 'grp1' ? { id: 'grp1', members: ['host1'] } : null),
    };
    const scopedScreenService = createScreenShareService({
      userRepository,
      privacyService,
      groupRepository,
    });

    await expect(scopedScreenService.joinRoom('guest1', 'ss_host1_other')).rejects.toThrow(
      /not a participant/i,
    );
    await expect(scopedScreenService.joinRoom('guest1', 'ss_guest1_host1')).rejects.toThrow(
      /Blocked/i,
    );
    await expect(scopedScreenService.joinRoom('guest1', 'ss_grp1')).rejects.toThrow(
      /not authorized/i,
    );

    const server = http.createServer();
    const { io } = createSocketServer({
      httpServer: server,
      corsOriginCheck: (_origin, cb) => cb(null, true),
      getAuth: () => ({
        verifyIdToken: async (token) => {
          if (token === 'host-token') return { uid: 'host1', name: 'Host' };
          if (token === 'guest-token') return { uid: 'guest1', name: 'Guest' };
          throw new Error('Unauthorized');
        },
      }),
      services: {
        chatService: {},
        groupService: {},
        userService: {},
        gameService: {},
        privacyService,
      },
      repositories: { chatRepository: {}, userRepository },
    });
    cleanups.push(() => new Promise((res) => io.close(() => server.close(res))));
    await new Promise((res) => server.listen(0, '127.0.0.1', res));
    const { port } = server.address();
    const url = `http://127.0.0.1:${port}`;

    const host = createClient(url, { auth: { token: 'host-token' }, reconnection: false });
    const guest = createClient(url, { auth: { token: 'guest-token' }, reconnection: false });
    cleanups.push(async () => { host.close(); guest.close(); });
    await Promise.all([
      new Promise((res) => host.on('connect', res)),
      new Promise((res) => guest.on('connect', res)),
    ]);

    // Blocked call_user emits call_error; uninitiated accept_call & webrtc_offer are blocked
    const callErrPromise = new Promise((res) => host.once('call_error', res));
    host.emit('call_user', { to: 'guest1', isVideo: true });
    const callErr = await callErrPromise;
    expect(callErr.error).toMatch(/unavailable/i);

    let receivedOffer = false;
    guest.on('webrtc_offer', () => { receivedOffer = true; });
    host.emit('webrtc_offer', { to: 'guest1', offer: { type: 'offer', sdp: 'fake' } });
    await new Promise((res) => setTimeout(res, 60));
    expect(receivedOffer).toBe(false);
  });
});
