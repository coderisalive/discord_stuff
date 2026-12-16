const crypto = require('crypto');
const { v4: uuidv4 } = require('uuid');
const {
  normalizeEmail,
  normalizeIndianMobile,
  normalizeChatId,
  isValidEmail,
  generateUniqueAutoChatId,
} = require('../domain/chatId');
const {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ServiceUnavailableError,
  TooManyRequestsError,
  ValidationError,
} = require('../domain/errors');

const maskEmail = (email) => {
  const [local, domain] = String(email || '').split('@');
  if (!local || !domain) return '';
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}***@${domain}`;
};

const maskPhone = (mobile10) => {
  const s = String(mobile10 || '');
  if (s.length < 4) return '****';
  return `+91 ******${s.slice(-4)}`;
};

const generateSixDigitOtp = () => String(crypto.randomInt(100000, 1000000));

const createSignupOtpService = ({
  pendingSignupRepository,
  userRepository,
  chatIdService,
  brevoClient,
  diotpClient,
  getAuth,
  otpSecret,
  otpTtlMs = 15 * 60 * 1000,
  otpCooldownMs = 60 * 1000,
  otpMaxAttempts = 5,
  phoneWindowMs = 15 * 60 * 1000,
  maxRequestsPerPhoneWindow = 5,
  nowFn = () => Date.now(),
  logger,
}) => {
  const phoneRequestHistory = new Map();
  const sessionLocks = new Map();

  const withSessionLock = (sessionId, fn) => {
    const prev = sessionLocks.get(sessionId) || Promise.resolve();
    const run = prev.then(fn, fn);
    const tail = run.catch(() => {});
    sessionLocks.set(sessionId, tail);
    tail.finally(() => {
      if (sessionLocks.get(sessionId) === tail) {
        sessionLocks.delete(sessionId);
      }
    });
    return run;
  };

  const enforcePhoneRateLimit = (mobile10, now) => {
    const timestamps = (phoneRequestHistory.get(mobile10) || []).filter(
      (ts) => now - ts < phoneWindowMs,
    );
    if (timestamps.length >= maxRequestsPerPhoneWindow) {
      phoneRequestHistory.set(mobile10, timestamps);
      throw new TooManyRequestsError(
        'Too many OTP requests for this mobile number. Please wait before trying again.',
      );
    }
    timestamps.push(now);
    phoneRequestHistory.set(mobile10, timestamps);
  };

  const hashOtp = ({ sessionId, channel, otp }) =>
    crypto
      .createHmac('sha256', otpSecret || 'freindsflow-otp-secret')
      .update(`${sessionId}:${channel}:${otp}`)
      .digest('hex');

  const timingSafeCompareOtp = ({ sessionId, channel, candidateOtp, storedHash }) => {
    if (!storedHash || typeof candidateOtp !== 'string') return false;
    const candidateHash = hashOtp({ sessionId, channel, otp: candidateOtp.trim() });
    const a = Buffer.from(candidateHash, 'hex');
    const b = Buffer.from(storedHash, 'hex');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  };

  const assertEmailAndPhoneUnique = async (normalizedEmail, normalizedPhone, mobile10) => {
    const existingEmail = userRepository.findByEmail
      ? await userRepository.findByEmail(normalizedEmail)
      : null;
    if (existingEmail) {
      throw new ConflictError('An account with this email address already exists');
    }

    if (userRepository.findByPhone) {
      const existingByE164 = await userRepository.findByPhone(normalizedPhone);
      const existingBy10 = existingByE164 ? null : await userRepository.findByPhone(mobile10);
      if (existingByE164 || existingBy10) {
        throw new ConflictError('An account with this mobile number already exists');
      }
    }

    const authClient = getAuth?.();
    if (authClient && typeof authClient.getUserByEmail === 'function') {
      try {
        const fbUser = await authClient.getUserByEmail(normalizedEmail);
        if (fbUser) {
          throw new ConflictError('An account with this email address already exists');
        }
      } catch (err) {
        if (err instanceof ConflictError) throw err;
      }
    }
  };

  return {
    requestSignupOtps: async ({ fullName, email, mobileNumber, password, confirmPassword }) => {
      const cleanName = (fullName || '').trim();
      const normEmail = normalizeEmail(email);
      const parsedPhone = normalizeIndianMobile(mobileNumber);

      if (!cleanName || cleanName.length > 80) {
        throw new ValidationError('Full name is required (max 80 characters)');
      }
      if (!isValidEmail(normEmail)) {
        throw new ValidationError('Enter a valid email address');
      }
      if (!parsedPhone.valid) {
        throw new ValidationError(parsedPhone.reason);
      }
      if (!password || password.length < 6) {
        throw new ValidationError('Password must be at least 6 characters');
      }
      if (password !== confirmPassword) {
        throw new ValidationError('Passwords do not match');
      }

      const { mobile10, e164: normPhone } = parsedPhone;
      await assertEmailAndPhoneUnique(normEmail, normPhone, mobile10);

      const now = nowFn();
      enforcePhoneRateLimit(mobile10, now);

      const sessionId = uuidv4();
      const emailOtp = generateSixDigitOtp();
      const expiresAt = now + otpTtlMs;
      const expiresMinutes = Math.max(1, Math.round(otpTtlMs / 60000));

      // Email OTP uses Brevo; Phone OTP uses DiOTP (generated & SHA-256 stored by DiOTP)
      const [emailResult, phoneResult] = await Promise.all([
        brevoClient.sendEmailOtp({
          toEmail: normEmail,
          toName: cleanName,
          otp: emailOtp,
          expiresMinutes,
        }),
        diotpClient.sendOtp({
          mobile10,
          countryCode: 91,
          channel: 'sms',
          purpose: 'signup',
        }),
      ]);

      if (!emailResult.sent && !phoneResult.sent) {
        const isRateLimited =
          phoneResult.code === 'DIOTP_RATE_LIMITED' ||
          phoneResult.status === 429 ||
          emailResult.status === 429;
        if (isRateLimited) {
          throw new TooManyRequestsError(phoneResult.message || emailResult.message);
        }
        throw new ServiceUnavailableError(
          `Failed to deliver verification codes. Email: ${emailResult.message || 'error'}. Phone: ${phoneResult.message || 'error'}`,
          {
            emailError: emailResult.message,
            phoneError: phoneResult.message,
          },
        );
      }

      const parsedPhoneExpiresAt = phoneResult.expiresAt ? Date.parse(phoneResult.expiresAt) : NaN;
      const phoneExpiresAt = phoneResult.sent
        ? Math.max(expiresAt, Number.isFinite(parsedPhoneExpiresAt) ? parsedPhoneExpiresAt : 0)
        : 0;

      const sessionRecord = {
        sessionId,
        fullName: cleanName,
        normalizedEmail: normEmail,
        normalizedPhone: normPhone,
        mobile10,
        emailOtpHash: emailResult.sent
          ? hashOtp({ sessionId, channel: 'email', otp: emailOtp })
          : null,
        emailSent: Boolean(emailResult.sent),
        phoneOtpSent: Boolean(phoneResult.sent),
        phoneRequestId: phoneResult.sent ? phoneResult.requestId : null,
        emailVerified: false,
        phoneVerified: false,
        emailAttempts: 0,
        phoneAttempts: 0,
        emailCooldownUntil: emailResult.sent ? now + otpCooldownMs : 0,
        phoneCooldownUntil: phoneResult.sent ? now + otpCooldownMs : 0,
        emailExpiresAt: emailResult.sent ? expiresAt : 0,
        phoneExpiresAt,
        expiresAt: Math.max(now + otpTtlMs * 2, phoneExpiresAt + otpTtlMs),
        completed: false,
        createdAt: now,
        updatedAt: now,
      };

      await pendingSignupRepository.create(sessionId, sessionRecord);

      return {
        sessionId,
        expiresAt,
        expiresInSeconds: Math.floor(otpTtlMs / 1000),
        cooldownSeconds: Math.ceil(otpCooldownMs / 1000),
        partialDelivery: !(emailResult.sent && phoneResult.sent),
        emailStatus: {
          sent: Boolean(emailResult.sent),
          error: emailResult.sent ? null : emailResult.message,
          maskedTarget: maskEmail(normEmail),
          cooldownRemainingSeconds: emailResult.sent ? Math.ceil(otpCooldownMs / 1000) : 0,
        },
        smsStatus: {
          sent: Boolean(phoneResult.sent),
          error: phoneResult.sent ? null : phoneResult.message,
          maskedTarget: maskPhone(mobile10),
          cooldownRemainingSeconds: phoneResult.sent ? Math.ceil(otpCooldownMs / 1000) : 0,
        },
      };
    },

    verifyChannelOtp: async ({ sessionId, channel, otp }) => {
      const normalizedChannel = channel === 'phone' || channel === 'sms' ? 'phone' : channel;
      if (normalizedChannel !== 'email' && normalizedChannel !== 'phone') {
        throw new ValidationError('Channel must be email or phone');
      }
      const cleanOtp = String(otp || '').trim();
      if (!/^\d{6}$/.test(cleanOtp)) {
        throw new ValidationError('OTP must be a 6-digit code');
      }

      if (normalizedChannel === 'email') {
        const now = nowFn();
        return pendingSignupRepository.runSessionTransaction(sessionId, async (session) => {
          if (session.completed) {
            throw new ConflictError('Signup has already been completed');
          }
          if (now > session.expiresAt) {
            throw new ValidationError('Signup session has expired. Please restart signup.');
          }
          if (session.emailVerified) {
            return {
              updates: null,
              result: {
                sessionId,
                channel: 'email',
                verified: true,
                emailVerified: true,
                phoneVerified: Boolean(session.phoneVerified),
                readyToComplete: Boolean(session.phoneVerified),
              },
            };
          }
          if (!session.emailOtpHash) {
            throw new ValidationError(
              'No active email verification code. Please resend a new code.',
            );
          }
          if (now > (session.emailExpiresAt || 0)) {
            return {
              updates: { emailOtpHash: null, updatedAt: now },
              errorToThrow: new ValidationError(
                'Your email verification code has expired. Please resend a new code.',
              ),
            };
          }

          const currentAttempts = session.emailAttempts || 0;
          if (currentAttempts >= otpMaxAttempts) {
            throw new TooManyRequestsError(
              'Maximum email verification attempts reached. Please request a new code.',
            );
          }

          const matched = timingSafeCompareOtp({
            sessionId,
            channel: 'email',
            candidateOtp: cleanOtp,
            storedHash: session.emailOtpHash,
          });

          if (!matched) {
            const nextAttempts = currentAttempts + 1;
            const remaining = Math.max(0, otpMaxAttempts - nextAttempts);
            const errorToThrow =
              remaining === 0
                ? new TooManyRequestsError(
                    'Maximum email verification attempts reached. Please request a new code.',
                  )
                : new ValidationError(
                    `Invalid email verification code. ${remaining} attempt${remaining === 1 ? '' : 's'} left.`,
                  );
            return {
              updates: {
                emailAttempts: nextAttempts,
                ...(remaining === 0 ? { emailOtpHash: null } : {}),
                updatedAt: now,
              },
              errorToThrow,
            };
          }

          const phoneVerified = Boolean(session.phoneVerified);
          return {
            updates: {
              emailVerified: true,
              emailOtpHash: null,
              emailAttempts: 0,
              updatedAt: now,
            },
            result: {
              sessionId,
              channel: 'email',
              verified: true,
              emailVerified: true,
              phoneVerified,
              readyToComplete: phoneVerified,
            },
          };
        });
      }

      // Phone OTP verified remotely through DiOTP REST API inside per-session serialization lock
      return withSessionLock(sessionId, async () => {
        const now = nowFn();
        const session = await pendingSignupRepository.findById(sessionId);
        if (!session) throw new NotFoundError('Signup session not found or expired');
        if (session.completed) throw new ConflictError('Signup has already been completed');
        if (now > session.expiresAt) {
          throw new ValidationError('Signup session has expired. Please restart signup.');
        }

        if (session.phoneVerified) {
          return {
            sessionId,
            channel: 'phone',
            verified: true,
            emailVerified: Boolean(session.emailVerified),
            phoneVerified: true,
            readyToComplete: Boolean(session.emailVerified),
          };
        }

        if (!session.phoneOtpSent || !session.phoneRequestId) {
          throw new ValidationError(
            'No active phone verification code. Please resend a new code.',
          );
        }
        if (now > (session.phoneExpiresAt || 0)) {
          await pendingSignupRepository.update(sessionId, {
            phoneOtpSent: false,
            phoneRequestId: null,
            updatedAt: now,
          });
          throw new ValidationError(
            'Your phone verification code has expired. Please resend a new code.',
          );
        }
        if ((session.phoneAttempts || 0) >= otpMaxAttempts) {
          throw new TooManyRequestsError(
            'Maximum phone verification attempts reached. Please request a new code.',
          );
        }

        const diotpRes = await diotpClient.verifyOtp({
          requestId: session.phoneRequestId,
          code: cleanOtp,
        });

        if (diotpRes.verified) {
          return pendingSignupRepository.runSessionTransaction(sessionId, async (latest) => ({
            updates: {
              phoneVerified: true,
              phoneAttempts: 0,
              phoneRequestId: null,
              updatedAt: nowFn(),
            },
            result: {
              sessionId,
              channel: 'phone',
              verified: true,
              emailVerified: Boolean(latest.emailVerified),
              phoneVerified: true,
              readyToComplete: Boolean(latest.emailVerified),
            },
          }));
        }

        if (diotpRes.code === 'DIOTP_OTP_EXPIRED' || diotpRes.code === 'DIOTP_NOT_FOUND') {
          await pendingSignupRepository.update(sessionId, {
            phoneOtpSent: false,
            phoneRequestId: null,
            updatedAt: now,
          });
          throw new ValidationError(diotpRes.message);
        }
        if (diotpRes.code === 'DIOTP_TOO_MANY_ATTEMPTS') {
          await pendingSignupRepository.update(sessionId, {
            phoneOtpSent: false,
            phoneRequestId: null,
            phoneAttempts: otpMaxAttempts,
            updatedAt: now,
          });
          throw new TooManyRequestsError(diotpRes.message);
        }
        if (diotpRes.status === 503) {
          throw new ServiceUnavailableError(diotpRes.message);
        }
        if (diotpRes.status === 429) {
          throw new TooManyRequestsError(diotpRes.message);
        }

        return pendingSignupRepository.runSessionTransaction(sessionId, async (latest) => {
          const nextAttempts = (latest.phoneAttempts || 0) + 1;
          const remaining = Math.max(0, otpMaxAttempts - nextAttempts);
          const errorToThrow =
            remaining === 0
              ? new TooManyRequestsError(
                  'Maximum phone verification attempts reached. Please request a new code.',
                )
              : new ValidationError(
                  `Invalid phone verification code. ${remaining} attempt${remaining === 1 ? '' : 's'} left.`,
                );
          return {
            updates: {
              phoneAttempts: nextAttempts,
              ...(remaining === 0 ? { phoneOtpSent: false, phoneRequestId: null } : {}),
              updatedAt: nowFn(),
            },
            errorToThrow,
          };
        });
      });
    },

    resendOtp: async ({ sessionId, channel = 'both' }) => {
      const normalizedChannel = channel === 'phone' ? 'sms' : channel;
      const session = await pendingSignupRepository.findById(sessionId);
      if (!session) throw new NotFoundError('Signup session not found or expired');
      if (session.completed) throw new ConflictError('Signup has already been completed');

      const now = nowFn();
      if (now > session.expiresAt) {
        throw new ValidationError('Signup session expired. Please start signup again.');
      }

      const wantsEmail = normalizedChannel === 'email' || normalizedChannel === 'both';
      const wantsPhone = normalizedChannel === 'sms' || normalizedChannel === 'both';

      if (wantsEmail && now < (session.emailCooldownUntil || 0)) {
        const waitSec = Math.ceil((session.emailCooldownUntil - now) / 1000);
        throw new TooManyRequestsError(
          `Please wait ${waitSec}s before requesting another email code.`,
        );
      }
      if (wantsPhone && now < (session.phoneCooldownUntil || 0)) {
        const waitSec = Math.ceil((session.phoneCooldownUntil - now) / 1000);
        throw new TooManyRequestsError(
          `Please wait ${waitSec}s before requesting another phone code.`,
        );
      }

      if (wantsPhone) {
        enforcePhoneRateLimit(session.mobile10, now);
      }

      const expiresMinutes = Math.max(1, Math.round(otpTtlMs / 60000));
      const newEmailOtp = wantsEmail ? generateSixDigitOtp() : null;

      const [emailResult, phoneResult] = await Promise.all([
        wantsEmail
          ? brevoClient.sendEmailOtp({
              toEmail: session.normalizedEmail,
              toName: session.fullName,
              otp: newEmailOtp,
              expiresMinutes,
            })
          : Promise.resolve({ sent: false, skipped: true }),
        wantsPhone
          ? diotpClient.sendOtp({
              mobile10: session.mobile10,
              countryCode: 91,
              channel: 'sms',
              purpose: 'signup',
            })
          : Promise.resolve({ sent: false, skipped: true }),
      ]);

      if (wantsEmail && !emailResult.sent && !wantsPhone) {
        if (emailResult.status === 429) throw new TooManyRequestsError(emailResult.message);
        throw new ServiceUnavailableError(emailResult.message || 'Failed to resend email OTP');
      }
      if (wantsPhone && !phoneResult.sent && !wantsEmail) {
        if (phoneResult.status === 429) throw new TooManyRequestsError(phoneResult.message);
        throw new ServiceUnavailableError(phoneResult.message || 'Failed to resend phone OTP');
      }
      if (wantsEmail && wantsPhone && !emailResult.sent && !phoneResult.sent) {
        throw new ServiceUnavailableError(
          phoneResult.message || emailResult.message || 'Failed to resend verification codes',
        );
      }

      const updates = {
        expiresAt: now + otpTtlMs * 2,
        updatedAt: now,
      };

      if (wantsEmail && emailResult.sent) {
        updates.emailOtpHash = hashOtp({ sessionId, channel: 'email', otp: newEmailOtp });
        updates.emailSent = true;
        updates.emailVerified = false;
        updates.emailAttempts = 0;
        updates.emailExpiresAt = now + otpTtlMs;
        updates.emailCooldownUntil = now + otpCooldownMs;
      }

      if (wantsPhone && phoneResult.sent) {
        const parsedPhoneExpiresAt = phoneResult.expiresAt ? Date.parse(phoneResult.expiresAt) : NaN;
        updates.phoneOtpSent = true;
        updates.phoneRequestId = phoneResult.requestId;
        updates.phoneVerified = false;
        updates.phoneAttempts = 0;
        updates.phoneExpiresAt = Math.max(
          now + otpTtlMs,
          Number.isFinite(parsedPhoneExpiresAt) ? parsedPhoneExpiresAt : 0,
        );
        updates.phoneCooldownUntil = now + otpCooldownMs;
      }

      await pendingSignupRepository.update(sessionId, updates);

      return {
        sessionId,
        expiresInSeconds: Math.floor(otpTtlMs / 1000),
        emailVerified: updates.emailVerified ?? Boolean(session.emailVerified),
        phoneVerified: updates.phoneVerified ?? Boolean(session.phoneVerified),
        emailStatus: wantsEmail
          ? {
              sent: Boolean(emailResult.sent),
              error: emailResult.sent ? null : emailResult.message,
              cooldownRemainingSeconds: emailResult.sent ? Math.ceil(otpCooldownMs / 1000) : 0,
            }
          : null,
        smsStatus: wantsPhone
          ? {
              sent: Boolean(phoneResult.sent),
              error: phoneResult.sent ? null : phoneResult.message,
              cooldownRemainingSeconds: phoneResult.sent ? Math.ceil(otpCooldownMs / 1000) : 0,
            }
          : null,
      };
    },

    completeSignup: async ({ sessionId, password, publicKey, encryptedPrivateKey }) => {
      const session = await pendingSignupRepository.findById(sessionId);
      if (!session) throw new NotFoundError('Signup session not found or expired');
      if (session.completed) throw new ConflictError('Signup has already been completed');

      const now = nowFn();
      if (now > session.expiresAt) {
        throw new ValidationError('Signup verification session expired. Please start again.');
      }
      if (!session.emailVerified || !session.phoneVerified) {
        throw new ForbiddenError(
          'Both email and phone OTP verification must succeed before creating your account.',
        );
      }
      if (!password || password.length < 6) {
        throw new ValidationError('Password must be at least 6 characters');
      }

      await assertEmailAndPhoneUnique(
        session.normalizedEmail,
        session.normalizedPhone,
        session.mobile10,
      );

      const authClient = getAuth?.();
      if (!authClient) {
        throw new ServiceUnavailableError('Authentication provider is not configured');
      }

      const chatId = chatIdService?.generateInitialChatId
        ? await chatIdService.generateInitialChatId(session.fullName, session.normalizedEmail)
        : await generateUniqueAutoChatId(
            (cand) =>
              userRepository.isChatIdReservedOrHistorical
                ? userRepository.isChatIdReservedOrHistorical(normalizeChatId(cand))
                : userRepository.chatIdExists(cand),
            session.fullName,
            session.normalizedEmail,
          );
      const normalizedChatId = normalizeChatId(chatId);

      let createdAuthUser;
      try {
        createdAuthUser = await authClient.createUser({
          email: session.normalizedEmail,
          password,
          displayName: session.fullName,
          emailVerified: true,
        });
      } catch (err) {
        const code = err?.code || '';
        if (code === 'auth/email-already-exists') {
          throw new ConflictError('An account with this email address already exists');
        }
        logger?.error('Firebase createUser failed during verified signup', { error: err });
        throw new ServiceUnavailableError('Could not create authentication account');
      }

      const uid = createdAuthUser.uid;
      const nowIso = new Date(now).toISOString();
      const userData = {
        uid,
        firebaseUID: uid,
        fullName: session.fullName,
        name: session.fullName,
        email: session.normalizedEmail,
        normalizedEmail: session.normalizedEmail,
        emailVerified: true,
        mobileNumber: session.normalizedPhone,
        normalizedPhone: session.normalizedPhone,
        phoneVerified: true,
        profilePicture: '',
        avatar: '',
        chatId,
        normalizedChatId,
        accountVisibility: 'public',
        emailDiscoverable: false,
        phoneDiscoverable: false,
        chatIdChanged: false,
        chatIdChangedAt: null,
        publicKey: publicKey || null,
        encryptedPrivateKey: encryptedPrivateKey || null,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      const searchIndex = chatIdService?.buildSearchIndex
        ? chatIdService.buildSearchIndex(userData)
        : null;

      try {
        await pendingSignupRepository.completeVerifiedSignupAtomically({
          sessionId,
          uid,
          userData,
          normalizedEmail: session.normalizedEmail,
          normalizedPhone: session.normalizedPhone,
          normalizedChatId,
          searchIndex,
          nowMs: now,
        });
      } catch (err) {
        if (typeof authClient.deleteUser === 'function') {
          await authClient.deleteUser(uid).catch(() => {});
        }
        throw err;
      }

      const customToken =
        typeof authClient.createCustomToken === 'function'
          ? await authClient.createCustomToken(uid)
          : null;

      return {
        uid,
        user: userData,
        customToken,
      };
    },
  };
};

module.exports = {
  createSignupOtpService,
  maskEmail,
  maskPhone,
  generateSixDigitOtp,
};
