const { z } = require('zod');

const nonEmptyId = z.string().trim().min(1).max(128);

const createRoomSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  maxParticipants: z.coerce.number().int().min(2).max(10).default(2),
});

const joinRoomSchema = z
  .object({
    roomId: nonEmptyId.optional(),
    roomCode: z.string().trim().min(3).max(24).optional(),
  })
  .refine((d) => Boolean(d.roomId || d.roomCode), {
    message: 'roomId or roomCode is required',
  });

const initUploadSchema = z.object({
  roomId: nonEmptyId,
  fileName: z.string().trim().min(1).max(255),
  fileSize: z.coerce.number().int().positive(),
  mimeType: z.string().trim().min(1).max(120),
  chunkSize: z.coerce.number().int().min(64 * 1024).max(10 * 1024 * 1024).default(2 * 1024 * 1024),
  sha256Hint: z.string().trim().regex(/^[a-f0-9]{64}$/i).optional(),
});

const chunkIndexParamSchema = z.object({
  uploadId: nonEmptyId,
  chunkIndex: z.coerce.number().int().min(0).max(100000),
});

const movieUploadCompleteSocketSchema = z.object({
  roomId: nonEmptyId,
  movieId: nonEmptyId,
});

const movieDownloadProgressSocketSchema = z.object({
  roomId: nonEmptyId,
  status: z.enum(['idle', 'downloading', 'paused', 'verifying', 'verified', 'error']),
  progress: z.number().min(0).max(100),
  bytesPerSecond: z.number().min(0).optional(),
});

const movieReadySocketSchema = z.object({
  roomId: nonEmptyId,
  verified: z.boolean(),
  ready: z.boolean(),
});

const moviePlaybackCommandSchema = z.object({
  roomId: nonEmptyId,
  position: z.number().min(0).optional(),
  playbackRate: z.number().min(0.25).max(4).optional(),
  eventId: z.string().trim().min(1).max(128).optional(),
});

const screenJoinSchema = z.object({
  roomId: nonEmptyId,
  targetUid: nonEmptyId.optional(),
});

const screenSignalSchema = z.object({
  roomId: nonEmptyId,
  to: nonEmptyId,
  offer: z.any().optional(),
  answer: z.any().optional(),
  candidate: z.any().optional(),
  iceRestart: z.boolean().optional(),
});

const screenParticipantUpdateSchema = z.object({
  roomId: nonEmptyId,
  micMuted: z.boolean().optional(),
  cameraOn: z.boolean().optional(),
  screenSharing: z.boolean().optional(),
  hasSystemAudio: z.boolean().optional(),
});

module.exports = {
  createRoomSchema,
  joinRoomSchema,
  initUploadSchema,
  chunkIndexParamSchema,
  movieUploadCompleteSocketSchema,
  movieDownloadProgressSocketSchema,
  movieReadySocketSchema,
  moviePlaybackCommandSchema,
  screenJoinSchema,
  screenSignalSchema,
  screenParticipantUpdateSchema,
};
