import { describe, it, expect, vi } from 'vitest';
import { createUploadService } from '../../src/services/uploadService';
import { runCleanupPass, FORTY_EIGHT_HOURS_MS } from '../../src/jobs/cleanupJob';
import { parseEnv } from '../../src/config/env';
import { redact } from '../../src/infrastructure/logger';

describe('uploadService, cleanupJob, env, and logger', () => {
  it('validates MIME types, size limits, and honors skipTrack for avatars', async () => {
    const mediaStorage = {
      isConfigured: () => true,
      uploadFile: vi.fn(async ({ folder }) => ({
        fileId: 'ik-1',
        url: `https://ik.example${folder}file.png`,
      })),
    };
    const uploadRepository = { trackUpload: vi.fn(async () => 'doc-1') };
    const uploadService = createUploadService({
      mediaStorage,
      uploadRepository,
      maxBytes: 1024,
    });

    await expect(uploadService.uploadMedia({ file: null, uploaderUid: 'u1' })).rejects.toThrow(
      /No file uploaded/,
    );

    await expect(
      uploadService.uploadMedia({
        file: { mimetype: 'text/html', size: 100, originalname: 'x.html', buffer: Buffer.from('x') },
        uploaderUid: 'u1',
      }),
    ).rejects.toThrow(/Unsupported media type/);

    await expect(
      uploadService.uploadMedia({
        file: { mimetype: 'image/png', size: 2048, originalname: 'big.png', buffer: Buffer.alloc(10) },
        uploaderUid: 'u1',
      }),
    ).rejects.toThrow(/exceeds maximum/);

    const validPngBuffer = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    const validWebmBuffer = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x00]);

    // Spoofed binary signature must be rejected even if mimetype header matches
    await expect(
      uploadService.uploadMedia({
        file: { mimetype: 'image/png', size: 100, originalname: 'evil.png', buffer: Buffer.from('<svg>') },
        uploaderUid: 'u1',
      }),
    ).rejects.toThrow(/signature/);

    // Audio uploads cannot evade 48h TTL cleanup via skipTrack=true
    await expect(
      uploadService.uploadMedia({
        file: { mimetype: 'audio/webm', size: 100, originalname: 'note.webm', buffer: validWebmBuffer },
        uploaderUid: 'u1',
        skipTrack: true,
      }),
    ).rejects.toThrow(/avatar image/i);

    // Avatar upload with skipTrack=true must NOT be tracked for 48h deletion
    const avatarRes = await uploadService.uploadMedia({
      file: { mimetype: 'image/png', size: 100, originalname: 'avatar.png', buffer: validPngBuffer },
      uploaderUid: 'u1',
      skipTrack: true,
    });
    expect(avatarRes.fileId).toBe('ik-1');
    expect(uploadRepository.trackUpload).not.toHaveBeenCalled();

    // Chat media upload with skipTrack=false MUST be tracked
    await uploadService.uploadMedia({
      file: { mimetype: 'audio/webm', size: 100, originalname: 'note.webm', buffer: validWebmBuffer },
      uploaderUid: 'u1',
      skipTrack: false,
    });
    expect(uploadRepository.trackUpload).toHaveBeenCalledTimes(1);
  });

  it('cleans up expired uploads and handles 404 gracefully', async () => {
    const mediaStorage = {
      isConfigured: () => true,
      deleteFile: vi
        .fn()
        .mockResolvedValueOnce({})
        .mockRejectedValueOnce(Object.assign(new Error('File not found'), { status: 404 })),
    };
    const uploadRepository = {
      findExpiredUploads: vi.fn(async () => [
        { id: 'd1', fileId: 'f1' },
        { id: 'd2', fileId: 'f2' },
      ]),
      deleteUploadRecord: vi.fn(async () => {}),
    };

    const now = 1_000_000_000;
    const res = await runCleanupPass({ uploadRepository, mediaStorage, now });
    expect(res).toEqual({ deleted: 1, skipped: false });
    expect(uploadRepository.findExpiredUploads).toHaveBeenCalledWith(now - FORTY_EIGHT_HOURS_MS);
    expect(uploadRepository.deleteUploadRecord).toHaveBeenCalledTimes(2);
  });

  it('parses env and redacts sensitive fields in logs', () => {
    const parsed = parseEnv({ PORT: '6000', NODE_ENV: 'test', CORS_ORIGINS: 'https://a.com, https://b.com' });
    expect(parsed.PORT).toBe(6000);
    expect(parsed.OTP_TTL_MS).toBe(15 * 60 * 1000);
    expect(parsed.DIOTP_BASE_URL).toBe('https://api-diotp.diorbit.com/v1');
    expect(parsed.corsAllowedOrigins).toEqual(['https://a.com', 'https://b.com']);
    expect(() => parseEnv({ PORT: '99999' })).toThrow();

    const safe = redact({
      password: 'secret',
      token: 'abc',
      diotp_api_key: 'diotp-secret-key',
      nested: { encryptedPrivateKey: 'xyz', ok: 1 },
    });
    expect(safe.password).toBe('[REDACTED]');
    expect(safe.token).toBe('[REDACTED]');
    expect(safe.diotp_api_key).toBe('[REDACTED]');
    expect(safe.nested.encryptedPrivateKey).toBe('[REDACTED]');
    expect(safe.nested.ok).toBe(1);
  });
});
