import { describe, it, expect } from 'vitest';
import {
  isAllowedVideoDeclaration,
  verifyVideoMagicBytes,
  sanitizeDisplayFileName,
} from '../../src/domain/videoSignature';
import {
  ROOM_STATES,
  canTransition,
  assertTransition,
  generateRoomCode,
  derivePrePlaybackRoomState,
} from '../../src/domain/watchPartyStateMachine';
import {
  createInitialPlaybackState,
  computeExpectedPosition,
  applyPlaybackCommand,
} from '../../src/domain/watchPartyPlayback';
import { signDownloadToken, verifyDownloadToken } from '../../src/infrastructure/downloadToken';
import { resolveSafePath } from '../../src/infrastructure/movieStorage';
import { createMediaProbe, parseFfprobeJson } from '../../src/infrastructure/mediaProbe';

describe('Watch Party domain, security, and media probe helpers', () => {
  it('validates video declarations and rejects spoofed magic bytes', () => {
    expect(isAllowedVideoDeclaration('movie.mp4', 'video/mp4')).toBe(true);
    expect(isAllowedVideoDeclaration('clip.webm', 'video/webm')).toBe(true);
    expect(isAllowedVideoDeclaration('malware.exe', 'video/mp4')).toBe(false);

    const validMp4 = Buffer.from([
      0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32,
    ]);
    expect(verifyVideoMagicBytes(validMp4)).toEqual({ valid: true, detectedContainer: 'mp4' });

    const validWebm = Buffer.concat([
      Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01]),
      Buffer.from('webm'),
    ]);
    expect(verifyVideoMagicBytes(validWebm)).toEqual({ valid: true, detectedContainer: 'webm' });

    const spoofedExe = Buffer.from('MZ\x90\x00This is an executable disguised as mp4');
    expect(verifyVideoMagicBytes(spoofedExe).valid).toBe(false);

    expect(sanitizeDisplayFileName('../../evil/movie?.mp4')).toBe('movie_.mp4');
  });

  it('enforces valid room state transitions and Ready Together derivation', () => {
    expect(canTransition(ROOM_STATES.CREATED, ROOM_STATES.UPLOADING)).toBe(true);
    expect(canTransition(ROOM_STATES.CREATED, ROOM_STATES.PLAYING)).toBe(false);
    expect(() => assertTransition(ROOM_STATES.WAITING_FOR_READY, ROOM_STATES.PLAYING)).toThrow();
    expect(generateRoomCode()).toMatch(/^WP-[A-Z0-9]{6}$/);

    const room = { roomId: 'r1', movieId: 'm1', status: ROOM_STATES.AVAILABLE };
    expect(
      derivePrePlaybackRoomState(room, [
        { userId: 'u1', verified: true, ready: true, downloadStatus: 'verified' },
        { userId: 'u2', verified: false, ready: false, downloadStatus: 'downloading' },
      ]),
    ).toBe(ROOM_STATES.DOWNLOADING);

    expect(
      derivePrePlaybackRoomState(room, [
        { userId: 'u1', verified: true, ready: true, downloadStatus: 'verified' },
        { userId: 'u2', verified: true, ready: false, downloadStatus: 'verified' },
      ]),
    ).toBe(ROOM_STATES.WAITING_FOR_READY);

    expect(
      derivePrePlaybackRoomState(room, [
        { userId: 'u1', verified: true, ready: true, downloadStatus: 'verified' },
        { userId: 'u2', verified: true, ready: true, downloadStatus: 'verified' },
      ]),
    ).toBe(ROOM_STATES.READY);
  });

  it('computes authoritative playback state with idempotency and sequence numbers', () => {
    const t0 = 100000;
    const init = createInitialPlaybackState('r1', 'host1', t0);

    expect(() =>
      applyPlaybackCommand(init, ROOM_STATES.DOWNLOADING, { eventType: 'play', position: 0 }),
    ).toThrow();

    const p1 = applyPlaybackCommand(init, ROOM_STATES.READY, {
      eventType: 'play',
      position: 10,
      eventId: 'evt-1',
      now: t0 + 1000,
    });
    expect(p1.nextRoomStatus).toBe(ROOM_STATES.PLAYING);
    expect(p1.state.sequenceNumber).toBe(1);
    expect(computeExpectedPosition(p1.state, t0 + 6000)).toBeCloseTo(15, 2);

    // Duplicate eventId must be idempotent
    const dup = applyPlaybackCommand(p1.state, p1.nextRoomStatus, {
      eventType: 'play',
      position: 10,
      eventId: 'evt-1',
      now: t0 + 7000,
    });
    expect(dup.duplicate).toBe(true);
    expect(dup.state.sequenceNumber).toBe(1);

    const seek = applyPlaybackCommand(p1.state, p1.nextRoomStatus, {
      eventType: 'seek',
      position: 120,
      duration: 100,
      eventId: 'evt-2',
      now: t0 + 8000,
    });
    expect(seek.state.currentPosition).toBe(100);
    expect(seek.state.sequenceNumber).toBe(2);
  });

  it('signs/verifies expiring download tokens and blocks path traversal', () => {
    const secret = 'super-secret-signing-key-for-tests';
    const { token } = signDownloadToken({
      roomId: 'r1',
      movieId: 'm1',
      uid: 'u1',
      ttlMs: 5000,
      secret,
    });

    const verified = verifyDownloadToken(token, secret);
    expect(verified?.uid).toBe('u1');
    expect(verifyDownloadToken(`${token}tampered`, secret)).toBeNull();

    const expired = signDownloadToken({
      roomId: 'r1',
      movieId: 'm1',
      uid: 'u1',
      ttlMs: -100,
      secret,
    });
    expect(verifyDownloadToken(expired.token, secret)).toBeNull();

    expect(() => resolveSafePath('/tmp/movies', '../../etc/passwd')).toThrow(/Path traversal/);
  });

  it('parses FFprobe JSON and falls back cleanly when binary is unavailable', async () => {
    const sampleJson = JSON.stringify({
      format: { duration: '3600.5', size: '104857600', format_name: 'mov,mp4,m4a,3gp,3g2,mj2' },
      streams: [
        { codec_type: 'video', codec_name: 'h264', width: 1920, height: 1080 },
        { codec_type: 'audio', codec_name: 'aac' },
      ],
    });
    const parsed = parseFfprobeJson(sampleJson, 100);
    expect(parsed).toMatchObject({
      duration: 3600.5,
      resolution: '1920x1080',
      videoCodec: 'h264',
      audioCodec: 'aac',
      probeEngine: 'ffprobe',
    });

    const fallbackProbe = createMediaProbe({
      execFn: async () => {
        throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
      },
    });
    const fallback = await fallbackProbe.probeFile({
      filePath: 'test.mp4',
      fileSize: 555,
      detectedContainer: 'mp4',
    });
    expect(fallback.probeEngine).toBe('fallback');
    expect(fallback.containerFormat).toBe('mp4');
    expect(fallback.fileSize).toBe(555);
  });
});
