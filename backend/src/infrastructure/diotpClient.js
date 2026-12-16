const crypto = require('crypto');
const axios = require('axios');

const DEFAULT_DIOTP_BASE_URL = 'https://api-diotp.diorbit.com/v1';

const normalizeBaseUrl = (baseUrl) => {
  const cleaned = String(baseUrl || DEFAULT_DIOTP_BASE_URL)
    .trim()
    .replace(/\/+$/, '');
  return cleaned.endsWith('/v1') ? cleaned : `${cleaned}/v1`;
};

const buildDiotpEndpoints = (baseUrl = DEFAULT_DIOTP_BASE_URL) => {
  const root = normalizeBaseUrl(baseUrl);
  return {
    sendUrl: `${root}/otp/send`,
    verifyUrl: `${root}/otp/verify`,
  };
};

/**
 * Classifies DiOTP REST API HTTP status codes and `{ error: { code, message } }` envelopes
 * using stable error codes without leaking API credentials or OTP values.
 */
const classifyDiotpError = (err, data, action) => {
  const status = err?.response?.status ?? err?.status;
  const payload = data || err?.response?.data || {};
  const apiError = payload?.error && typeof payload.error === 'object' ? payload.error : null;
  const diotpCode = String(apiError?.code || (typeof payload?.error === 'string' ? payload.error : '') || '')
    .trim()
    .toLowerCase();
  const providerMessage = String(apiError?.message || payload?.message || '').trim();

  if (status === 402 || diotpCode === 'insufficient_balance' || diotpCode === 'trial_used_up') {
    const message =
      diotpCode === 'trial_used_up'
        ? 'DiOTP free trial messages are exhausted. Enable live mode or add wallet balance in DiOTP.'
        : 'SMS delivery failed due to insufficient DiOTP wallet balance.';
    return {
      code: 'DIOTP_INSUFFICIENT_BALANCE',
      diotpCode: diotpCode || 'insufficient_balance',
      status: 503,
      message,
    };
  }

  if (status === 403 && diotpCode === 'trial_restricted') {
    return {
      code: 'DIOTP_TRIAL_RESTRICTED',
      diotpCode,
      status: 403,
      message:
        'DiOTP test mode only permits sending OTPs to the mobile number verified on your DiOTP account.',
    };
  }

  if (status === 401 || diotpCode === 'unauthorized') {
    return {
      code: 'DIOTP_AUTH_ERROR',
      diotpCode: diotpCode || 'unauthorized',
      status: 503,
      message: 'DiOTP API credentials are invalid or missing permissions.',
    };
  }

  if (diotpCode === 'to_many_attempts' || diotpCode === 'too_many_attempts') {
    return {
      code: 'DIOTP_TOO_MANY_ATTEMPTS',
      diotpCode,
      status: 429,
      message: 'Maximum phone verification attempts reached. Please request a new code.',
    };
  }

  if (
    status === 429 ||
    diotpCode === 'resend_cooldown' ||
    diotpCode === 'phone_hourly_limit' ||
    diotpCode === 'phone_daily_limit' ||
    diotpCode === 'api_key_minute_limit' ||
    diotpCode === 'rate_limited' ||
    diotpCode === 'test_limit'
  ) {
    const rateMessages = {
      resend_cooldown: 'Please wait a moment before requesting another SMS code.',
      phone_hourly_limit: 'Hourly OTP limit reached for this mobile number. Please try again later.',
      phone_daily_limit: 'Daily OTP limit reached for this mobile number. Please try again tomorrow.',
      api_key_minute_limit: 'OTP service is busy right now. Please try again shortly.',
      test_limit: 'DiOTP daily free test message limit reached. Switch to live mode in DiOTP.',
    };
    return {
      code: 'DIOTP_RATE_LIMITED',
      diotpCode: diotpCode || 'rate_limited',
      status: 429,
      message:
        rateMessages[diotpCode] ||
        providerMessage ||
        'Too many OTP requests. Please wait before trying again.',
    };
  }

  if (status === 409 || status === 410 || diotpCode === 'not_pending' || diotpCode === 'expired') {
    return {
      code: 'DIOTP_OTP_EXPIRED',
      diotpCode: diotpCode || 'expired',
      status: 400,
      message: 'Your phone OTP has expired or is no longer active. Please resend a new code.',
    };
  }

  if (action === 'verify' && (diotpCode === 'invalid_code' || status === 400 || status === 422)) {
    return {
      code: 'DIOTP_INVALID_OTP',
      diotpCode: diotpCode || 'invalid_code',
      status: 400,
      message: 'Invalid phone verification code.',
    };
  }

  if (status === 400 || status === 422) {
    return {
      code: 'DIOTP_BAD_REQUEST',
      diotpCode: diotpCode || 'bad_request',
      status: 400,
      message: providerMessage || 'DiOTP rejected the mobile number or OTP request.',
    };
  }

  return {
    code: 'DIOTP_UPSTREAM_ERROR',
    diotpCode: diotpCode || 'upstream_error',
    status: 503,
    message: 'Unable to reach DiOTP SMS service right now. Please try again.',
  };
};

const createDiotpClient = ({
  apiKey,
  baseUrl = DEFAULT_DIOTP_BASE_URL,
  httpClient = axios,
  timeoutMs = 15000,
  maxSendRetries = 1,
  retryDelayMs = 350,
  logger,
} = {}) => {
  const { sendUrl, verifyUrl } = buildDiotpEndpoints(baseUrl);
  const isConfigured = () => Boolean(apiKey);

  const authHeaders = (idempotencyKey) => ({
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
    ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
  });

  const isTransientSendFailure = (err) => {
    const status = err?.response?.status;
    if (!err?.response) return true;
    return status >= 500 || status === 408;
  };

  return {
    isConfigured,

    /**
     * Generates and sends a 6-digit OTP via DiOTP (`POST /v1/otp/send`).
     * Retries transient network/5xx failures using the same `Idempotency-Key` so
     * duplicate SMS codes are never triggered.
     */
    sendOtp: async ({
      mobile10,
      countryCode = 91,
      channel = 'sms',
      purpose = 'signup',
      idempotencyKey = crypto.randomUUID(),
    }) => {
      if (!isConfigured()) {
        return {
          sent: false,
          code: 'DIOTP_NOT_CONFIGURED',
          status: 503,
          message: 'DiOTP SMS service is not configured (missing DIOTP_API_KEY).',
        };
      }

      const payload = {
        to: String(mobile10 || '').trim(),
        country_code: Number(countryCode) || 91,
        channel,
        purpose,
      };
      const reqConfig = {
        headers: authHeaders(idempotencyKey),
        timeout: timeoutMs,
      };

      let lastErr = null;
      for (let attempt = 0; attempt <= maxSendRetries; attempt += 1) {
        try {
          const res = await httpClient.post(sendUrl, payload, reqConfig);
          const data = res?.data;
          if (res?.status >= 400 || data?.error || data?.success === false) {
            const classified = classifyDiotpError({ status: res?.status }, data, 'send');
            logger?.warn('DiOTP OTP send rejected', {
              code: classified.code,
              diotpCode: classified.diotpCode,
              status: classified.status,
              attempt: attempt + 1,
            });
            return { sent: false, ...classified };
          }
          if (!data?.request_id) {
            logger?.warn('DiOTP OTP send returned malformed response without request_id');
            return {
              sent: false,
              code: 'DIOTP_UPSTREAM_ERROR',
              status: 503,
              message: 'DiOTP returned an unexpected response while sending OTP.',
            };
          }
          logger?.info('DiOTP OTP send accepted', {
            channel: data.channel || channel,
            expiresAt: data.expires_at || null,
            attempt: attempt + 1,
          });
          return {
            sent: true,
            requestId: String(data.request_id),
            channel: data.channel || channel,
            expiresAt: data.expires_at || null,
          };
        } catch (err) {
          lastErr = err;
          if (attempt < maxSendRetries && isTransientSendFailure(err)) {
            if (retryDelayMs > 0) {
              await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
            }
            continue;
          }
          break;
        }
      }

      const classified = classifyDiotpError(lastErr, lastErr?.response?.data, 'send');
      logger?.warn('DiOTP OTP send failed', {
        code: classified.code,
        diotpCode: classified.diotpCode,
        status: classified.status,
      });
      return { sent: false, ...classified };
    },

    /**
     * Verifies a user-submitted OTP against DiOTP using the active `request_id` (`POST /v1/otp/verify`).
     */
    verifyOtp: async ({ requestId, code }) => {
      if (!isConfigured()) {
        return {
          verified: false,
          code: 'DIOTP_NOT_CONFIGURED',
          status: 503,
          message: 'DiOTP SMS service is not configured (missing DIOTP_API_KEY).',
        };
      }
      if (!requestId) {
        return {
          verified: false,
          code: 'DIOTP_OTP_EXPIRED',
          status: 400,
          message: 'No active phone verification session found. Please resend a new code.',
        };
      }

      try {
        const res = await httpClient.post(
          verifyUrl,
          {
            request_id: String(requestId).trim(),
            code: String(code || '').trim(),
          },
          {
            headers: authHeaders(),
            timeout: timeoutMs,
          },
        );
        const data = res?.data;
        if (res?.status >= 400 || data?.error || data?.success === false) {
          const classified = classifyDiotpError({ status: res?.status }, data, 'verify');
          return { verified: false, ...classified };
        }
        return { verified: true };
      } catch (err) {
        const classified = classifyDiotpError(err, err?.response?.data, 'verify');
        logger?.warn('DiOTP OTP verify failed', {
          code: classified.code,
          diotpCode: classified.diotpCode,
          status: classified.status,
        });
        return { verified: false, ...classified };
      }
    },
  };
};

module.exports = {
  createDiotpClient,
  buildDiotpEndpoints,
  DEFAULT_DIOTP_BASE_URL,
  classifyDiotpError,
};
