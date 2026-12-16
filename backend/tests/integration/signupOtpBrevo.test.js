import { describe, it, expect, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app';
import { createBrevoClient, BREVO_EMAIL_URL } from '../../src/infrastructure/brevoClient';
import {
  createDiotpClient,
  buildDiotpEndpoints,
} from '../../src/infrastructure/diotpClient';
import { createSignupOtpService } from '../../src/services/signupOtpService';
import { createAuthService } from '../../src/services/authService';
import { createChatIdService } from '../../src/services/chatIdService';
import { normalizeChatId } from '../../src/domain/chatId';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../src/domain/errors';

const { sendUrl: DIOTP_SEND_URL, verifyUrl: DIOTP_VERIFY_URL } = buildDiotpEndpoints();

const createSignupOtpHarness = ({
  brevoOverrides = {},
  diotpOverrides = {},
  maxRequestsPerPhoneWindow = 5,
} = {}) => {
  const users = new Map();
  const emailReservations = new Map();
  const phoneReservations = new Map();
  const chatIdReservations = new Map();
  const historical = new Map();
  const searchIndexes = new Map();
  const pendingSignups = new Map();
  const authUsers = new Map();
  const sentEmails = [];
  const diotpCalls = [];
  const activeDiotpRequests = new Map();

  let fakeNow = 1_700_000_000_000;
  let diotpSeq = 1;
  let txLock = Promise.resolve();
  const runExclusive = (fn) => {
    const next = txLock.then(fn, fn);
    txLock = next.catch(() => {});
    return next;
  };

  const userRepository = {
    findByUid: async (uid) => (users.has(uid) ? { ...users.get(uid) } : null),
    findByEmail: async (normEmail) => {
      const r = emailReservations.get(normEmail);
      if (r && users.has(r.uid)) return { ...users.get(r.uid) };
      return [...users.values()].find((u) => u.normalizedEmail === normEmail) || null;
    },
    findByPhone: async (normPhone) => {
      const r = phoneReservations.get(normPhone);
      if (r && users.has(r.uid)) return { ...users.get(r.uid) };
      return [...users.values()].find((u) => u.normalizedPhone === normPhone) || null;
    },
    findByChatId: async (cid) => {
      const norm = normalizeChatId(cid);
      const res = chatIdReservations.get(norm);
      if (res && users.has(res.uid)) return { ...users.get(res.uid) };
      return [...users.values()].find((u) => u.normalizedChatId === norm) || null;
    },
    chatIdExists: async (cid) => chatIdReservations.has(normalizeChatId(cid)),
    isChatIdReservedOrHistorical: async (cid) => {
      const norm = normalizeChatId(cid);
      return chatIdReservations.has(norm) || historical.has(norm);
    },
  };

  const pendingSignupRepository = {
    create: async (sessionId, data) => {
      pendingSignups.set(sessionId, { id: sessionId, ...data });
      return pendingSignups.get(sessionId);
    },
    findById: async (sessionId) =>
      pendingSignups.has(sessionId) ? { ...pendingSignups.get(sessionId) } : null,
    update: async (sessionId, updates) => {
      pendingSignups.set(sessionId, { ...pendingSignups.get(sessionId), ...updates });
    },
    delete: async (sessionId) => {
      pendingSignups.delete(sessionId);
    },
    runSessionTransaction: async (sessionId, handler) =>
      runExclusive(async () => {
        const cur = pendingSignups.get(sessionId);
        if (!cur) throw new NotFoundError('Signup session not found or expired');
        const { updates, result, errorToThrow } = await handler({ ...cur });
        if (updates && Object.keys(updates).length > 0) {
          pendingSignups.set(sessionId, { ...cur, ...updates });
        }
        if (errorToThrow) throw errorToThrow;
        return result;
      }),
    completeVerifiedSignupAtomically: async ({
      sessionId,
      uid,
      userData,
      normalizedEmail,
      normalizedPhone,
      normalizedChatId,
      searchIndex,
      nowMs,
    }) =>
      runExclusive(async () => {
        const pending = pendingSignups.get(sessionId);
        if (!pending) throw new NotFoundError('Signup session not found');
        if (pending.completed) throw new ConflictError('Signup has already been completed');
        if (nowMs > pending.expiresAt) throw new ValidationError('Signup session expired');
        if (!pending.emailVerified || !pending.phoneVerified) {
          throw new ForbiddenError('Both OTPs must be verified');
        }
        if (emailReservations.has(normalizedEmail)) {
          throw new ConflictError('An account with this email already exists');
        }
        if (phoneReservations.has(normalizedPhone)) {
          throw new ConflictError('An account with this mobile number already exists');
        }
        users.set(uid, { uid, ...userData });
        emailReservations.set(normalizedEmail, { uid, normalizedEmail });
        phoneReservations.set(normalizedPhone, { uid, normalizedPhone });
        chatIdReservations.set(normalizedChatId, { uid, normalizedChatId });
        if (searchIndex) searchIndexes.set(uid, searchIndex);
        pendingSignups.set(sessionId, {
          ...pending,
          completed: true,
          completedUid: uid,
          emailOtpHash: null,
          phoneRequestId: null,
        });
        return users.get(uid);
      }),
  };

  let uidSeq = 1;
  const mockAuth = {
    verifyIdToken: async (token) => {
      if (token.startsWith('uid:')) {
        const uid = token.slice(4);
        const u = authUsers.get(uid);
        if (u) return { uid, email: u.email, name: u.displayName };
      }
      throw new Error('Invalid token');
    },
    getUserByEmail: async (email) => {
      const found = [...authUsers.values()].find((u) => u.email === email);
      if (!found) {
        const err = new Error('Not found');
        err.code = 'auth/user-not-found';
        throw err;
      }
      return found;
    },
    createUser: async ({ email, password, displayName, emailVerified }) => {
      const exists = [...authUsers.values()].some((u) => u.email === email);
      if (exists) {
        const err = new Error('Email exists');
        err.code = 'auth/email-already-exists';
        throw err;
      }
      const uid = `uid-${uidSeq++}`;
      const rec = { uid, email, password, displayName, emailVerified };
      authUsers.set(uid, rec);
      return rec;
    },
    deleteUser: async (uid) => {
      authUsers.delete(uid);
    },
    createCustomToken: async (uid) => `custom-jwt-for-${uid}`,
  };

  const mockHttp = {
    post: vi.fn(async (url, body, config) => {
      if (brevoOverrides.emailHandler && url === BREVO_EMAIL_URL) {
        return brevoOverrides.emailHandler(url, body, config);
      }
      if (diotpOverrides.sendHandler && url === DIOTP_SEND_URL) {
        return diotpOverrides.sendHandler(url, body, config);
      }
      if (diotpOverrides.verifyHandler && url === DIOTP_VERIFY_URL) {
        return diotpOverrides.verifyHandler(url, body, config);
      }

      if (url === BREVO_EMAIL_URL) {
        const codeMatch = String(body.textContent).match(/\b(\d{6})\b/);
        sentEmails.push({ url, body, headers: config.headers, otp: codeMatch?.[1] });
        return { status: 201, data: { messageId: 'email-1' } };
      }

      if (url === DIOTP_SEND_URL) {
        const requestId = `diotp-req-${diotpSeq++}`;
        const otp = String(700000 + diotpSeq);
        const expiresAtMs = fakeNow + 5 * 60 * 1000;
        activeDiotpRequests.set(requestId, {
          otp,
          mobile: body.to,
          expiresAt: expiresAtMs,
          attempts: 0,
        });
        diotpCalls.push({
          type: 'send',
          url,
          body,
          headers: config.headers,
          requestId,
          otp,
        });
        return {
          status: 200,
          data: {
            request_id: requestId,
            channel: body.channel || 'sms',
            expires_at: new Date(expiresAtMs).toISOString(),
          },
        };
      }

      if (url === DIOTP_VERIFY_URL) {
        diotpCalls.push({ type: 'verify', url, body, headers: config.headers });
        const record = activeDiotpRequests.get(body.request_id);
        if (!record) {
          const err = new Error('Not pending');
          err.response = {
            status: 409,
            data: {
              error: {
                code: 'not_pending',
                message: 'Verification request is no longer active',
                request_id: 'err-1',
              },
            },
          };
          throw err;
        }
        if (fakeNow > record.expiresAt) {
          const err = new Error('Expired');
          err.response = {
            status: 410,
            data: {
              error: {
                code: 'expired',
                message: 'The OTP has expired',
                request_id: 'err-2',
              },
            },
          };
          throw err;
        }
        if (record.otp !== String(body.code)) {
          record.attempts += 1;
          if (record.attempts >= 5) {
            const err = new Error('Too many attempts');
            err.response = {
              status: 429,
              data: {
                error: {
                  code: 'to_many_attempts',
                  message: 'Maximum verification attempts exceeded',
                  request_id: 'err-3',
                },
              },
            };
            throw err;
          }
          const err = new Error('Invalid code');
          err.response = {
            status: 400,
            data: {
              error: {
                code: 'invalid_code',
                message: 'Invalid OTP code',
                request_id: 'err-4',
              },
            },
          };
          throw err;
        }
        activeDiotpRequests.delete(body.request_id);
        return {
          status: 200,
          data: { success: true, message: 'verified' },
        };
      }

      throw new Error(`Unexpected URL ${url}`);
    }),
  };

  const brevoClient = createBrevoClient({
    apiKey: 'test-brevo-key',
    senderEmail: 'noreply@freindsflow.app',
    senderName: 'FreindsFlow',
    smsSender: 'FreindsFlow',
    httpClient: mockHttp,
  });

  const diotpClient = createDiotpClient({
    apiKey: 'test-diotp-key',
    baseUrl: 'https://api-diotp.diorbit.com/v1',
    retryDelayMs: 0,
    httpClient: mockHttp,
  });

  // Ensure root URL without /v1 also resolves cleanly to the same /v1/otp/* endpoints
  expect(buildDiotpEndpoints('https://api-diotp.diorbit.com')).toEqual({
    sendUrl: DIOTP_SEND_URL,
    verifyUrl: DIOTP_VERIFY_URL,
  });

  const chatIdService = createChatIdService({
    userRepository,
    lookupSecret: 'test-secret-123456',
  });

  const signupOtpService = createSignupOtpService({
    pendingSignupRepository,
    userRepository,
    chatIdService,
    brevoClient,
    diotpClient,
    getAuth: () => mockAuth,
    otpSecret: 'test-otp-hmac-secret',
    otpTtlMs: 15 * 60 * 1000,
    otpCooldownMs: 60 * 1000,
    otpMaxAttempts: 5,
    phoneWindowMs: 15 * 60 * 1000,
    maxRequestsPerPhoneWindow,
    nowFn: () => fakeNow,
  });

  const authService = createAuthService({
    userRepository,
    chatIdService,
    getAuth: () => mockAuth,
    httpClient: mockHttp,
    firebaseApiKey: 'test-firebase-api-key',
  });

  const noopLimiter = (_req, _res, next) => next();
  const appCtx = createApp({
    firebase: {
      admin: {},
      getFirestore: () => ({}),
      getAuth: () => mockAuth,
      isFirebaseConfigured: () => true,
    },
    repositories: { userRepository, pendingSignupRepository },
    services: {
      authService,
      chatIdService,
      signupOtpService,
    },
    limiters: { apiLimiter: noopLimiter, authLimiter: noopLimiter, uploadLimiter: noopLimiter },
  });

  return {
    app: appCtx.app,
    sentEmails,
    diotpCalls,
    activeDiotpRequests,
    users,
    authUsers,
    pendingSignups,
    mockHttp,
    advanceTimeMs: (ms) => {
      fakeNow += ms;
    },
  };
};

describe('Brevo Email + DiOTP SMS OTP Verification for Signup', () => {
  let env;

  beforeEach(() => {
    env = createSignupOtpHarness();
  });

  const validSignupPayload = {
    fullName: 'Prem Kumar',
    email: 'prem@example.com',
    mobileNumber: '+919876543210',
    password: 'Password123!',
    confirmPassword: 'Password123!',
  };

  it('1, 2, 3, 7 & login: requests OTP via DiOTP & Brevo, verifies both, blocks invalid numbers & duplicate accounts, and preserves login lookup', async () => {
    // Rejects invalid Indian mobile numbers on backend
    const invalidPhone = await request(env.app)
      .post('/api/v1/auth/signup/send-otp')
      .send({ ...validSignupPayload, mobileNumber: '1234567890' });
    expect(invalidPhone.status).toBe(400);

    // Normalizes 10-digit mobile for DiOTP
    const reqRes = await request(env.app)
      .post('/api/v1/auth/signup/send-otp')
      .send({ ...validSignupPayload, mobileNumber: '9876543210' });

    expect(reqRes.status).toBe(200);
    expect(reqRes.body.data.emailStatus.sent).toBe(true);
    expect(reqRes.body.data.smsStatus.sent).toBe(true);
    expect(env.sentEmails).toHaveLength(1);
    expect(env.diotpCalls.filter((c) => c.type === 'send')).toHaveLength(1);

    const sendCall = env.diotpCalls.find((c) => c.type === 'send');
    expect(sendCall.url).toBe('https://api-diotp.diorbit.com/v1/otp/send');
    expect(sendCall.headers.Authorization).toBe('Bearer test-diotp-key');
    expect(sendCall.headers['Idempotency-Key']).toBeTruthy();
    expect(sendCall.body).toEqual({
      to: '9876543210',
      country_code: 91,
      channel: 'sms',
      purpose: 'signup',
    });

    const emailOtp = env.sentEmails[0].otp;
    const phoneOtp = sendCall.otp;
    const { sessionId } = reqRes.body.data;
    const pending = env.pendingSignups.get(sessionId);

    // Pending session stores DiOTP request_id, never plaintext password or phone OTP
    expect(pending.password).toBeUndefined();
    expect(pending.phoneRequestId).toBe(sendCall.requestId);
    expect(pending.smsOtpHash).toBeUndefined();

    // Verify phone via DiOTP /v1/otp/verify
    const phoneVerify = await request(env.app)
      .post('/api/v1/auth/signup/verify-phone')
      .send({ sessionId, otp: phoneOtp });
    expect(phoneVerify.status).toBe(200);
    expect(phoneVerify.body.data.phoneVerified).toBe(true);
    expect(phoneVerify.body.data.readyToComplete).toBe(false);

    const verifyCall = env.diotpCalls.find((c) => c.type === 'verify');
    expect(verifyCall.url).toBe('https://api-diotp.diorbit.com/v1/otp/verify');
    expect(verifyCall.headers.Authorization).toBe('Bearer test-diotp-key');
    expect(verifyCall.body).toEqual({
      request_id: sendCall.requestId,
      code: phoneOtp,
    });

    // Partial verification cannot complete signup
    const onlyOneComplete = await request(env.app)
      .post('/api/v1/auth/signup/complete')
      .send({ sessionId, password: validSignupPayload.password });
    expect(onlyOneComplete.status).toBe(403);
    expect(env.users.size).toBe(0);

    // Verify email OTP
    const emailVerify = await request(env.app)
      .post('/api/v1/auth/signup/verify-email')
      .send({ sessionId, otp: emailOtp });
    expect(emailVerify.status).toBe(200);
    expect(emailVerify.body.data.readyToComplete).toBe(true);

    // Complete verified signup
    const completeRes = await request(env.app)
      .post('/api/v1/auth/signup/complete')
      .send({ sessionId, password: validSignupPayload.password });
    expect(completeRes.status).toBe(201);
    expect(completeRes.body.data.customToken).toMatch(/^custom-jwt-for-uid-/);
    expect(completeRes.body.data.user.phoneVerified).toBe(true);
    expect(completeRes.body.data.user.mobileNumber).toBe('+919876543210');

    // Duplicate email & duplicate mobile rejected
    const dupEmail = await request(env.app)
      .post('/api/v1/auth/signup/send-otp')
      .send({ ...validSignupPayload, mobileNumber: '9111222333' });
    expect(dupEmail.status).toBe(409);

    const dupPhone = await request(env.app)
      .post('/api/v1/auth/signup/send-otp')
      .send({ ...validSignupPayload, email: 'other@example.com' });
    expect(dupPhone.status).toBe(409);

    // Existing login identifier resolution still works
    const lookupRes = await request(env.app)
      .post('/api/v1/auth/resolve-identifier')
      .send({ identifier: 'prem@example.com' });
    expect(lookupRes.status).toBe(200);
    expect(lookupRes.body.data.email).toBe('prem@example.com');
  });

  it('4, 5 & 6: rejects incorrect OTPs, enforces max 5 attempts, resends fresh DiOTP request_id after 60s cooldown, and rejects expired OTPs', async () => {
    const reqRes = await request(env.app).post('/api/v1/auth/signup/send-otp').send(validSignupPayload);
    const { sessionId } = reqRes.body.data;
    const validEmailOtp = env.sentEmails[0].otp;
    const firstSend = env.diotpCalls.find((c) => c.type === 'send');
    const wrongEmailOtp = validEmailOtp === '000000' ? '111111' : '000000';
    const wrongPhoneOtp = firstSend.otp === '222222' ? '333333' : '222222';

    // Cooldown prevents early resend before 60s
    const earlyResend = await request(env.app)
      .post('/api/v1/auth/signup/resend-phone-otp')
      .send({ sessionId });
    expect(earlyResend.status).toBe(429);

    // Single wrong phone OTP returns 400
    const badPhone = await request(env.app)
      .post('/api/v1/auth/signup/verify-phone')
      .send({ sessionId, otp: wrongPhoneOtp });
    expect(badPhone.status).toBe(400);

    // Concurrent wrong verification attempts trigger max 5 attempts lock
    const emailBurst = await Promise.all(
      Array.from({ length: 6 }, () =>
        request(env.app)
          .post('/api/v1/auth/signup/verify-email')
          .send({ sessionId, otp: wrongEmailOtp }),
      ),
    );
    expect(emailBurst.some((r) => r.status === 429)).toBe(true);

    const phoneBurst = await Promise.all(
      Array.from({ length: 5 }, () =>
        request(env.app)
          .post('/api/v1/auth/signup/verify-phone')
          .send({ sessionId, otp: wrongPhoneOtp }),
      ),
    );
    expect(phoneBurst.some((r) => r.status === 429)).toBe(true);

    // Resend after 60s cooldown issues new Brevo email OTP + new DiOTP request_id
    env.advanceTimeMs(61 * 1000);
    const resendEmail = await request(env.app)
      .post('/api/v1/auth/signup/resend-email-otp')
      .send({ sessionId });
    expect(resendEmail.status).toBe(200);
    expect(env.sentEmails).toHaveLength(2);

    const resendPhone = await request(env.app)
      .post('/api/v1/auth/signup/resend-phone-otp')
      .send({ sessionId });
    expect(resendPhone.status).toBe(200);
    expect(resendPhone.body.data.expiresInSeconds).toBe(900);

    const sendCalls = env.diotpCalls.filter((c) => c.type === 'send');
    expect(sendCalls).toHaveLength(2);
    expect(sendCalls[1].requestId).not.toBe(firstSend.requestId);
    expect(env.pendingSignups.get(sessionId).phoneRequestId).toBe(sendCalls[1].requestId);

    // Advance past 15m expiry -> expired OTPs rejected
    env.advanceTimeMs(16 * 60 * 1000);
    const expiredEmail = await request(env.app)
      .post('/api/v1/auth/signup/verify-email')
      .send({ sessionId, otp: env.sentEmails[1].otp });
    expect(expiredEmail.status).toBe(400);

    const expiredPhone = await request(env.app)
      .post('/api/v1/auth/signup/verify-phone')
      .send({ sessionId, otp: sendCalls[1].otp });
    expect(expiredPhone.status).toBe(400);
    expect(expiredPhone.body.error.message).toMatch(/expired/i);
  });

  it('8 & 9: handles DiOTP 402 insufficient_balance, 403 trial_restricted, and upstream API failures gracefully', async () => {
    const lowBalanceEnv = createSignupOtpHarness({
      diotpOverrides: {
        sendHandler: async () => {
          const err = new Error('Payment Required');
          err.response = {
            status: 402,
            data: {
              error: {
                code: 'insufficient_balance',
                message: 'Wallet balance too low',
                request_id: 'err-bal',
              },
            },
          };
          throw err;
        },
      },
    });

    const partialRes = await request(lowBalanceEnv.app)
      .post('/api/v1/auth/signup/send-otp')
      .send(validSignupPayload);
    expect(partialRes.status).toBe(207);
    expect(partialRes.body.data.partialDelivery).toBe(true);
    expect(partialRes.body.data.emailStatus.sent).toBe(true);
    expect(partialRes.body.data.smsStatus.sent).toBe(false);
    expect(partialRes.body.data.smsStatus.error).toMatch(/balance/i);

    const trialRestrictedEnv = createSignupOtpHarness({
      diotpOverrides: {
        sendHandler: async () => {
          const err = new Error('Forbidden');
          err.response = {
            status: 403,
            data: {
              error: {
                code: 'trial_restricted',
                message: 'Test mode restricted to verified phone',
                request_id: 'err-trial',
              },
            },
          };
          throw err;
        },
      },
    });
    const trialRes = await request(trialRestrictedEnv.app)
      .post('/api/v1/auth/signup/send-otp')
      .send(validSignupPayload);
    expect(trialRes.status).toBe(207);
    expect(trialRes.body.data.smsStatus.error).toMatch(/test mode/i);

    // Transient 502 on first DiOTP send automatically retries once with identical Idempotency-Key
    let attemptCount = 0;
    const idempotencyKeys = [];
    const retryEnv = createSignupOtpHarness({
      diotpOverrides: {
        sendHandler: async (url, body, config) => {
          attemptCount += 1;
          idempotencyKeys.push(config.headers['Idempotency-Key']);
          if (attemptCount === 1) {
            const err = new Error('Bad Gateway');
            err.response = { status: 502, data: { error: { code: 'upstream_error', message: 'Temporary outage' } } };
            throw err;
          }
          return {
            status: 200,
            data: {
              request_id: 'diotp-retry-ok',
              channel: 'sms',
              expires_at: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
            },
          };
        },
      },
    });
    const retryRes = await request(retryEnv.app)
      .post('/api/v1/auth/signup/send-otp')
      .send(validSignupPayload);
    expect(retryRes.status).toBe(200);
    expect(retryRes.body.data.smsStatus.sent).toBe(true);
    expect(attemptCount).toBe(2);
    expect(idempotencyKeys[0]).toBeTruthy();
    expect(idempotencyKeys[0]).toBe(idempotencyKeys[1]);

    const bothFailEnv = createSignupOtpHarness({
      brevoOverrides: {
        emailHandler: async () => {
          const err = new Error('Brevo down');
          err.response = { status: 500, data: { message: 'Brevo outage' } };
          throw err;
        },
      },
      diotpOverrides: {
        sendHandler: async () => {
          const err = new Error('DiOTP timeout');
          err.response = { status: 503, data: { error: { code: 'upstream_error', message: 'Timeout' } } };
          throw err;
        },
      },
    });

    const failRes = await request(bothFailEnv.app)
      .post('/api/v1/auth/signup/send-otp')
      .send(validSignupPayload);
    expect(failRes.status).toBe(503);
    expect(bothFailEnv.pendingSignups.size).toBe(0);
  });

  it('10: rate-limits repeated OTP requests per mobile number and surfaces DiOTP 429 limits', async () => {
    const limitedEnv = createSignupOtpHarness({ maxRequestsPerPhoneWindow: 2 });

    const r1 = await request(limitedEnv.app)
      .post('/api/v1/auth/signup/send-otp')
      .send({ ...validSignupPayload, email: 'a1@example.com' });
    expect(r1.status).toBe(200);

    const r2 = await request(limitedEnv.app)
      .post('/api/v1/auth/signup/send-otp')
      .send({ ...validSignupPayload, email: 'a2@example.com' });
    expect(r2.status).toBe(200);

    const r3 = await request(limitedEnv.app)
      .post('/api/v1/auth/signup/send-otp')
      .send({ ...validSignupPayload, email: 'a3@example.com' });
    expect(r3.status).toBe(429);
    expect(r3.body.error.message).toMatch(/too many/i);

    // DiOTP upstream 429 resend_cooldown surfaced cleanly when resending
    const upstreamRateEnv = createSignupOtpHarness();
    const initRes = await request(upstreamRateEnv.app)
      .post('/api/v1/auth/signup/send-otp')
      .send(validSignupPayload);
    upstreamRateEnv.advanceTimeMs(61 * 1000);
    const { sessionId } = initRes.body.data;

    upstreamRateEnv.mockHttp.post.mockImplementationOnce(async () => {
      const err = new Error('Too Many Requests');
      err.response = {
        status: 429,
        data: {
          error: {
            code: 'phone_hourly_limit',
            message: 'Hourly limit exceeded',
            request_id: 'err-rate',
          },
        },
      };
      throw err;
    });
    const upstreamRateRes = await request(upstreamRateEnv.app)
      .post('/api/v1/auth/signup/resend-phone-otp')
      .send({ sessionId });
    expect(upstreamRateRes.status).toBe(429);
    expect(upstreamRateRes.body.error.message).toMatch(/hourly otp limit/i);
  });
});
