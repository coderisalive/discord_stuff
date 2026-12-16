const { z } = require('zod');
const { isValidPhone, normalizeIndianMobile } = require('./chatId');

const chatIdParamSchema = z.object({
  chatId: z.string().trim().min(2).max(40),
});

const changeChatIdSchema = z.object({
  newChatId: z.string().trim().min(4).max(24),
});

const updatePrivacySchema = z
  .object({
    accountVisibility: z.enum(['public', 'private']).optional(),
    emailDiscoverable: z.boolean().optional(),
    phoneDiscoverable: z.boolean().optional(),
  })
  .refine(
    (d) =>
      d.accountVisibility !== undefined ||
      d.emailDiscoverable !== undefined ||
      d.phoneDiscoverable !== undefined,
    { message: 'At least one privacy setting must be provided' },
  );

const unifiedSearchQuerySchema = z
  .object({
    q: z.string().trim().max(120).optional(),
    query: z.string().trim().max(120).optional(),
    mode: z.enum(['auto', 'chatId', 'name', 'nameChatId', 'email', 'phone']).optional().default('auto'),
    name: z.string().trim().max(80).optional(),
    chatId: z.string().trim().max(40).optional(),
    limit: z.coerce.number().int().min(1).max(20).default(15),
    cursor: z.coerce.number().int().min(0).default(0),
  })
  .refine((d) => Boolean((d.q || d.query || '').trim() || (d.name && d.chatId)), {
    message: 'Search query is required',
  });

const startDirectConversationSchema = z
  .object({
    chatId: z.string().trim().min(2).max(40).optional(),
    targetUid: z.string().trim().min(1).max(128).optional(),
  })
  .refine((d) => Boolean(d.chatId || d.targetUid), {
    message: 'Target ChatID or UID is required',
  });

const sendMessageRequestSchema = z
  .object({
    recipientChatId: z.string().trim().min(2).max(40).optional(),
    targetUid: z.string().trim().min(1).max(128).optional(),
    introMessage: z.string().trim().min(1, 'Introductory message is required').max(500),
  })
  .refine((d) => Boolean(d.recipientChatId || d.targetUid), {
    message: 'Recipient ChatID or UID is required',
  });

const respondMessageRequestSchema = z.object({
  action: z.enum(['accept', 'decline']),
});

const listRequestsQuerySchema = z.object({
  direction: z.enum(['incoming', 'outgoing', 'all']).default('incoming'),
  status: z.enum(['pending', 'accepted', 'declined', 'blocked', 'all']).default('all'),
  limit: z.coerce.number().int().min(1).max(50).default(30),
});

const blockUserSchema = z
  .object({
    targetChatId: z.string().trim().min(2).max(40).optional(),
    targetUid: z.string().trim().min(1).max(128).optional(),
    requestId: z.string().trim().min(1).max(256).optional(),
  })
  .refine((d) => Boolean(d.targetChatId || d.targetUid), {
    message: 'Target ChatID or UID is required',
  });

const mobilePhoneSchema = z
  .string()
  .trim()
  .refine((val) => !val || isValidPhone(val), {
    message: 'Phone number must include country code (e.g. +14155552671)',
  });

const requestSignupOtpsSchema = z
  .object({
    fullName: z.string().trim().min(1, 'Full name is required').max(80),
    email: z.string().trim().email('Valid email address is required').max(254),
    mobileNumber: z
      .string()
      .trim()
      .min(10)
      .max(24)
      .refine((val) => normalizeIndianMobile(val).valid, {
        message: 'Enter a valid 10-digit Indian mobile number (with optional +91)',
      }),
    password: z.string().min(6, 'Password must be at least 6 characters').max(256),
    confirmPassword: z.string().min(6).max(256),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

const verifyChannelOtpSchema = z.object({
  sessionId: z.string().trim().min(10).max(128),
  otp: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'OTP must be a 6-digit code'),
});

const resendSignupOtpSchema = z.object({
  sessionId: z.string().trim().min(10).max(128),
  channel: z.enum(['email', 'sms', 'phone', 'both']).default('both'),
});

const resendSingleChannelOtpSchema = z.object({
  sessionId: z.string().trim().min(10).max(128),
});

const completeVerifiedSignupSchema = z.object({
  sessionId: z.string().trim().min(10).max(128),
  password: z.string().min(6).max(256),
  publicKey: z.string().min(1).max(2048).nullable().optional(),
  encryptedPrivateKey: z
    .object({
      ciphertext: z.string().min(1).max(8192),
      salt: z.string().min(1).max(512),
      iv: z.string().min(1).max(512),
    })
    .nullable()
    .optional(),
});

module.exports = {
  chatIdParamSchema,
  changeChatIdSchema,
  updatePrivacySchema,
  unifiedSearchQuerySchema,
  startDirectConversationSchema,
  sendMessageRequestSchema,
  respondMessageRequestSchema,
  listRequestsQuerySchema,
  blockUserSchema,
  mobilePhoneSchema,
  requestSignupOtpsSchema,
  verifyChannelOtpSchema,
  resendSignupOtpSchema,
  resendSingleChannelOtpSchema,
  completeVerifiedSignupSchema,
};
