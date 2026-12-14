import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import crypto from 'crypto';
import fsp from 'fs/promises';
import os from 'os';
import path from 'path';
import request from 'supertest';
import { createApp } from '../../src/app';
import { createLocalMovieStorage } from '../../src/infrastructure/movieStorage';
import { createMediaProbe } from '../../src/infrastructure/mediaProbe';
import { createWatchPartyService } from '../../src/services/watchPartyService';
import { createMovieUploadService } from '../../src/services/movieUploadService';
import { createScreenShareService } from '../../src/services/screenShareService';

const createWatchPartyApiHarness = async () => {
  const storageDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'wp-test-'));
  const movieStorage = createLocalMovieStorage({ rootDir: storageDir });
  const users = new Map([
    ['host1', { uid: 'host1', name: 'Host One', avatar: '' }],
    ['guest1', { uid: 'guest1', name: 'Guest One', avatar: '' }],
    ['outsider', { uid: 'outsider', name: 'Outsider', avatar: '' }],
  ]);
  const movies = new Map();
  const rooms = new Map();
  const participants = new Map(); // roomId -> Map(uid -> obj)

  const userRepository = {
    findByUid: async (uid) => users.get(uid) || null,
  };
  const movieRepository = {
    saveMovie: async (m) => { movies.set(m.movieId, m); return m; },
    findById: async (id) => movies.get(id) || null,
    deleteById: async (id) => movies.delete(id),
    findExpiredMovies: async () => [],
  };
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
      if (token === 'host-token') return { uid: 'host1', name: 'Host One' };
      if (token === 'guest-token') return { uid: 'guest1', name: 'Guest One' };
      if (token === 'outsider-token') return { uid: 'outsider', name: 'Outsider' };
      throw new Error('Bad token');
    },
  };

  const mediaProbe = createMediaProbe({
    execFn: async () =>
      JSON.stringify({
        format: { duration: '125.0', size: '100', format_name: 'mp4' },
        streams: [{ codec_type: 'video', codec_name: 'h264', width: 1280, height: 720 }],
      }),
  });

  const watchPartyService = createWatchPartyService({
    watchPartyRepository,
    movieRepository,
    movieStorage,
    userRepository,
  });

  const movieUploadService = createMovieUploadService({
    movieStorage,
    mediaProbe,
    movieRepository,
    watchPartyService,
    downloadSecret: 'test-download-secret-key-1234567890',
    maxFileBytes: 1024 * 1024,
    maxChunkBytes: 512 * 1024,
    movieTtlMs: 3600 * 1000,
  });

  const noopLimiter = (_req, _res, next) => next();
  const { app } = createApp({
    env: {
      NODE_ENV: 'test',
      PORT: 5001,
      UPLOAD_MAX_BYTES: 5 * 1024 * 1024,
      MOVIE_STORAGE_DIR: storageDir,
      MOVIE_MAX_BYTES: 1024 * 1024,
      MOVIE_CHUNK_MAX_BYTES: 512 * 1024,
      MOVIE_TTL_MS: 3600 * 1000,
      MOVIE_DOWNLOAD_SECRET: 'test-download-secret-key-1234567890',
      GAME_TTL_MS: 60000,
      corsAllowedOrigins: [],
      corsAllowedPatterns: [/^http:\/\/localhost:\d+$/],
    },
    firebase: {
      admin: {},
      getFirestore: () => ({}),
      getAuth: () => mockAuth,
      isFirebaseConfigured: () => true,
    },
    movieStorage,
    mediaProbe,
    repositories: { userRepository, movieRepository, watchPartyRepository },
    services: {
      authService: {},
      userService: {},
      chatService: {},
      groupService: {},
      uploadService: {},
      gameService: {},
      watchPartyService,
      movieUploadService,
      screenShareService: createScreenShareService({ userRepository }),
    },
    limiters: { apiLimiter: noopLimiter, authLimiter: noopLimiter, uploadLimiter: noopLimiter },
  });

  return { app, storageDir, movies };
};

describe('Watch Party REST API: chunked upload, resume, hash, range download & authz', () => {
  let harness;

  beforeEach(async () => {
    harness = await createWatchPartyApiHarness();
  });

  afterEach(async () => {
    await fsp.rm(harness.storageDir, { recursive: true, force: true });
  });

  it('supports resumable chunked upload, FFprobe metadata, Range download, SHA-256 & blocks unauthorized users', async () => {
    // 1. Create room
    const createRes = await request(harness.app)
      .post('/api/v1/watch-party/rooms')
      .set('Authorization', 'Bearer host-token')
      .send({ title: 'Movie Night' });
    expect(createRes.status).toBe(201);
    const { roomId, roomCode } = createRes.body.data.room;

    // 2. Guest joins by room code
    const joinRes = await request(harness.app)
      .post('/api/v1/watch-party/rooms/join')
      .set('Authorization', 'Bearer guest-token')
      .send({ roomCode });
    expect(joinRes.status).toBe(200);
    expect(joinRes.body.data.participants).toHaveLength(2);

    // 3. Build fake valid MP4 payload split across 2 chunks (chunkSize minimum is 64KB in schema)
    const mp4Header = Buffer.from([
      0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32,
    ]);
    const bodyBytes = Buffer.alloc(70 * 1024, 0x5a);
    const fullMovie = Buffer.concat([mp4Header, bodyBytes]);
    const expectedSha256 = crypto.createHash('sha256').update(fullMovie).digest('hex');

    const chunkSize = 64 * 1024;
    const chunk0 = fullMovie.subarray(0, chunkSize);
    const chunk1 = fullMovie.subarray(chunkSize);

    // Reject spoofed non-video file magic bytes
    const spoofInit = await request(harness.app)
      .post('/api/v1/watch-party/uploads/init')
      .set('Authorization', 'Bearer host-token')
      .send({
        roomId,
        fileName: 'evil.mp4',
        fileSize: fullMovie.length,
        mimeType: 'video/mp4',
        chunkSize,
      });
    expect(spoofInit.status).toBe(201);

    const spoofChunk = await request(harness.app)
      .put(`/api/v1/watch-party/uploads/${spoofInit.body.data.uploadId}/chunks/0`)
      .set('Authorization', 'Bearer host-token')
      .set('Content-Type', 'application/octet-stream')
      .send(Buffer.from('MZ\x90\x00not a real mp4 file'));
    expect(spoofChunk.status).toBe(400);

    await request(harness.app)
      .delete(`/api/v1/watch-party/uploads/${spoofInit.body.data.uploadId}`)
      .set('Authorization', 'Bearer host-token');

    // 4. Real upload + interrupted/resumed check
    const initRes = await request(harness.app)
      .post('/api/v1/watch-party/uploads/init')
      .set('Authorization', 'Bearer host-token')
      .send({
        roomId,
        fileName: 'sample.mp4',
        fileSize: fullMovie.length,
        mimeType: 'video/mp4',
        chunkSize,
        sha256Hint: expectedSha256,
      });
    expect(initRes.status).toBe(201);
    const { uploadId, movieId } = initRes.body.data;

    // Upload chunk 0 only, then inspect status (resume simulation)
    const up0 = await request(harness.app)
      .put(`/api/v1/watch-party/uploads/${uploadId}/chunks/0`)
      .set('Authorization', 'Bearer host-token')
      .set('Content-Type', 'application/octet-stream')
      .send(chunk0);
    expect(up0.status).toBe(200);

    const statusRes = await request(harness.app)
      .get(`/api/v1/watch-party/uploads/${uploadId}/status`)
      .set('Authorization', 'Bearer host-token');
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.data.uploadedChunks).toEqual([0]);

    // Upload remaining chunk 1 and complete
    const up1 = await request(harness.app)
      .put(`/api/v1/watch-party/uploads/${uploadId}/chunks/1`)
      .set('Authorization', 'Bearer host-token')
      .set('Content-Type', 'application/octet-stream')
      .send(chunk1);
    expect(up1.status).toBe(200);

    const completeRes = await request(harness.app)
      .post(`/api/v1/watch-party/uploads/${uploadId}/complete`)
      .set('Authorization', 'Bearer host-token');
    expect(completeRes.status).toBe(200);
    expect(completeRes.body.data.movie.sha256).toBe(expectedSha256);
    expect(completeRes.body.data.movie.resolution).toBe('1280x720');
    expect(completeRes.body.data.movie.storageReference).toBeUndefined();

    // 5. Unauthorized outsider cannot get download token or stream movie
    const outsiderTokenRes = await request(harness.app)
      .post(`/api/v1/watch-party/rooms/${roomId}/download-token`)
      .set('Authorization', 'Bearer outsider-token');
    expect(outsiderTokenRes.status).toBe(403);

    const outsiderStream = await request(harness.app)
      .get(`/api/v1/watch-party/movies/${movieId}/stream`)
      .set('Authorization', 'Bearer outsider-token');
    expect(outsiderStream.status).toBe(403);

    // 6. Guest obtains signed download token and performs paused/resumed Range download
    const tokenRes = await request(harness.app)
      .post(`/api/v1/watch-party/rooms/${roomId}/download-token`)
      .set('Authorization', 'Bearer guest-token');
    expect(tokenRes.status).toBe(200);
    const { token } = tokenRes.body.data;

    const splitPoint = 20000;
    const part1 = await request(harness.app)
      .get(`/api/v1/watch-party/movies/${movieId}/stream?token=${encodeURIComponent(token)}`)
      .set('Range', `bytes=0-${splitPoint - 1}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(part1.status).toBe(206);
    expect(part1.headers['x-content-sha256']).toBe(expectedSha256);

    const part2 = await request(harness.app)
      .get(`/api/v1/watch-party/movies/${movieId}/stream?token=${encodeURIComponent(token)}`)
      .set('Range', `bytes=${splitPoint}-`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(part2.status).toBe(206);

    const downloaded = Buffer.concat([part1.body, part2.body]);
    const downloadedHash = crypto.createHash('sha256').update(downloaded).digest('hex');
    expect(downloadedHash).toBe(expectedSha256);
  });
});
