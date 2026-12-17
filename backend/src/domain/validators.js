const { z } = require('zod');
const { isValidPhone } = require('./chatId');

const nonEmptyUid = z.string().trim().min(1).max(128);
const httpUrl = z
  .string()
  .url()
  .max(2048)
  .refine(
    (val) => {
      try {
        const parsed = new URL(val);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
      } catch {
        return false;
      }
    },
    { message: 'URL must use http or https protocol' },
  );
const optionalUrl = httpUrl.nullable().optional();

const encryptedKeyBackupSchema = z
  .object({
    ciphertext: z.string().min(1).max(8192),
    salt: z.string().min(1).max(512),
    iv: z.string().min(1).max(512),
  })
  .nullable()
  .optional();

const syncUserSchema = z.object({
  publicKey: z.string().min(1).max(2048).nullable().optional(),
  encryptedPrivateKey: encryptedKeyBackupSchema,
  fullName: z.string().trim().min(1).max(80).optional(),
  name: z.string().trim().min(1).max(80).optional(),
  mobileNumber: z
    .string()
    .trim()
    .max(24)
    .optional()
    .refine((val) => !val || isValidPhone(val), {
      message: 'Mobile number must include country code (e.g. +14155552671)',
    }),
  profilePicture: optionalUrl,
  avatar: optionalUrl,
  avatarFileId: z.string().trim().min(1).max(256).optional(),
});

const updateProfileSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    avatar: httpUrl.optional(),
    avatarFileId: z.string().trim().min(1).max(256).optional(),
  })
  .refine((data) => Boolean(data.name || data.avatar), {
    message: 'Name or avatar is required',
  });

const addContactSchema = z.object({
  contact: z.object({
    firebaseUID: nonEmptyUid.optional(),
    uid: nonEmptyUid.optional(),
    id: nonEmptyUid.optional(),
    name: z.string().trim().max(120).optional(),
    email: z.string().email().max(254).optional(),
    avatar: httpUrl.optional(),
  }),
});

const changePasswordSchema = z
  .object({
    oldPassword: z.string().min(1).max(256),
    newPassword: z.string().min(6).max(256),
    confirmPassword: z.string().min(6).max(256),
  })
  .refine((d) => d.newPassword === d.confirmPassword, {
    message: 'New passwords do not match',
    path: ['confirmPassword'],
  });

const resolveIdentifierSchema = z.object({
  identifier: z.string().trim().min(2).max(254),
});

const loginWithChatIdSchema = z.object({
  identifier: z.string().trim().min(2).max(254),
  password: z.string().min(1).max(128),
});

const searchUsersQuerySchema = z.object({
  query: z.string().trim().min(1).max(120),
});

const paginationQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  before: z.coerce.number().int().positive().optional(),
});

const deleteMessageParamsSchema = z.object({
  chatId: z.string().trim().min(1).max(256).optional(),
  groupId: z.string().trim().min(1).max(256).optional(),
  messageId: z.string().trim().min(1).max(256),
  type: z.enum(['local', 'global']),
});

const resetUnreadSchema = z.object({
  contactId: nonEmptyUid,
});

const wrappedKeySchema = z.object({
  wrappedKey: z.string().min(1).max(4096),
  iv: z.string().min(1).max(512),
});

const createGroupSchema = z.object({
  name: z.string().trim().min(1).max(100),
  members: z.array(nonEmptyUid).min(1).max(100),
  keyMap: z.record(z.string(), wrappedKeySchema).optional(),
});

const addGroupMemberSchema = z
  .object({
    newMemberUid: nonEmptyUid.optional(),
    chatId: z.string().trim().min(2).max(40).optional(),
    wrappedKey: wrappedKeySchema.nullable().optional(),
  })
  .refine((d) => Boolean(d.newMemberUid || d.chatId), {
    message: 'Member UID or Chat ID is required',
  });

const messageContentBase = {
  clientMessageId: z.string().trim().min(1).max(128).optional(),
  tempId: z.string().trim().min(1).max(128).optional(),
  text: z.string().max(10000).nullable().optional(),
  encryptedText: z.string().max(32000).nullable().optional(),
  iv: z.string().max(512).nullable().optional(),
  imageUrl: optionalUrl,
  audioUrl: optionalUrl,
  stickerUrl: optionalUrl,
  animationType: z.enum(['static', 'gif', 'lottie']).default('static'),
  messageType: z.enum(['text', 'image', 'audio', 'sticker', 'gif']).optional(),
  type: z.enum(['watch_party_invite', 'screen_share_invite']).optional(),
  roomId: z.string().trim().min(1).max(128).optional(),
  roomCode: z.string().trim().min(1).max(32).optional(),
  isViewOnce: z.boolean().default(false),
};

const sendDirectMessageSocketSchema = z
  .object({
    targetUid: nonEmptyUid,
    to: z.string().max(254).optional(),
    targetName: z.string().max(120).optional(),
    senderName: z.string().max(120).optional(),
    senderEmail: z.string().max(254).optional(),
    ...messageContentBase,
  })
  .refine(
    (d) => Boolean(d.text || d.encryptedText || d.imageUrl || d.audioUrl || d.stickerUrl),
    { message: 'Message content cannot be empty' },
  );

const sendGroupMessageSocketSchema = z
  .object({
    groupId: nonEmptyUid,
    senderName: z.string().max(120).optional(),
    ...messageContentBase,
  })
  .refine(
    (d) => Boolean(d.text || d.encryptedText || d.imageUrl || d.audioUrl || d.stickerUrl),
    { message: 'Group message content cannot be empty' },
  );

const markReadSocketSchema = z.object({
  chatId: z.string().trim().min(1).max(256),
  senderUid: nonEmptyUid,
});

const markOpenedSocketSchema = z.object({
  chatId: z.string().trim().min(1).max(256),
  messageId: z.string().trim().min(1).max(256),
  isGroup: z.boolean().optional().default(false),
});

const createGameSocketSchema = z.object({
  targetUid: nonEmptyUid,
  gameType: z.enum(['tictactoe', 'numberguess']).default('tictactoe'),
  senderName: z.string().max(120).optional(),
});

const joinGameSocketSchema = z.object({
  gameId: nonEmptyUid,
});

const makeMoveSocketSchema = z.object({
  gameId: nonEmptyUid,
  position: z.number().int().min(0).max(8),
});

const gameNumberSocketSchema = z.object({
  gameId: nonEmptyUid,
  value: z.coerce.number().int().min(1).max(100),
});

const callTargetSchema = z.object({
  to: nonEmptyUid,
  name: z.string().max(120).optional(),
  avatar: optionalUrl,
  isVideo: z.boolean().optional().default(false),
});

const callSignalSchema = z.object({
  to: nonEmptyUid,
  offer: z.any().optional(),
  answer: z.any().optional(),
  candidate: z.any().optional(),
});

module.exports = {
  syncUserSchema,
  updateProfileSchema,
  addContactSchema,
  changePasswordSchema,
  resolveIdentifierSchema,
  loginWithChatIdSchema,
  searchUsersQuerySchema,
  paginationQuerySchema,
  deleteMessageParamsSchema,
  resetUnreadSchema,
  createGroupSchema,
  addGroupMemberSchema,
  sendDirectMessageSocketSchema,
  sendGroupMessageSocketSchema,
  markReadSocketSchema,
  markOpenedSocketSchema,
  createGameSocketSchema,
  joinGameSocketSchema,
  makeMoveSocketSchema,
  gameNumberSocketSchema,
  callTargetSchema,
  callSignalSchema,
};
