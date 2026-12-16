const axios = require('axios');

const BREVO_EMAIL_URL = 'https://api.brevo.com/v3/smtp/email';
const BREVO_SMS_URL = 'https://api.brevo.com/v3/transactionalSMS/send';

/**
 * Normalizes upstream Brevo HTTP errors without leaking API keys or OTPs.
 */
const classifyBrevoError = (err, channel) => {
  const status = err?.response?.status;
  const rawMsg = String(err?.response?.data?.message || err?.message || '').toLowerCase();

  if (status === 429 || rawMsg.includes('rate limit') || rawMsg.includes('too many')) {
    return {
      code: 'BREVO_RATE_LIMITED',
      status: 429,
      message: `Brevo ${channel} rate limit reached. Please try again shortly.`,
    };
  }
  if (
    status === 402 ||
    rawMsg.includes('credit') ||
    rawMsg.includes('balance') ||
    rawMsg.includes('not enough')
  ) {
    return {
      code: 'BREVO_INSUFFICIENT_CREDITS',
      status: 503,
      message: 'SMS delivery failed due to insufficient Brevo SMS credits.',
    };
  }
  if (status === 401 || status === 403) {
    return {
      code: 'BREVO_AUTH_ERROR',
      status: 503,
      message: 'Brevo delivery service credentials are invalid or missing permissions.',
    };
  }
  if (status === 400) {
    return {
      code: 'BREVO_INVALID_RECIPIENT',
      status: 400,
      message:
        channel === 'email'
          ? 'Brevo rejected the email address. Check formatting and try again.'
          : 'Brevo rejected the mobile number. Include a valid country code and try again.',
    };
  }
  return {
    code: 'BREVO_UPSTREAM_ERROR',
    status: 503,
    message: `Unable to deliver ${channel} OTP right now. Please try again.`,
  };
};

const createBrevoClient = ({
  apiKey,
  senderEmail,
  senderName = 'FriendsFlow',
  smsSender = 'FriendsFlow',
  httpClient = axios,
  logger,
} = {}) => {
  const isEmailConfigured = () => Boolean(apiKey && senderEmail);
  const isSmsConfigured = () => Boolean(apiKey && smsSender);

  return {
    isEmailConfigured,
    isSmsConfigured,

    sendEmailOtp: async ({ toEmail, toName, otp, expiresMinutes = 5 }) => {
      if (!isEmailConfigured()) {
        return {
          sent: false,
          code: 'BREVO_NOT_CONFIGURED',
          message: 'Brevo email delivery is not configured on the server.',
        };
      }

      try {
        await httpClient.post(
          BREVO_EMAIL_URL,
          {
            sender: {
              name: senderName,
              email: senderEmail,
            },
            to: [{ email: toEmail, name: toName || toEmail }],
            subject: 'Your FriendsFlow verification code',
            textContent: `Your FriendsFlow email verification code is ${otp}. It expires in ${expiresMinutes} minutes.`,
            htmlContent: `<div style="font-family:sans-serif;max-width:480px;margin:0 auto;padding:20px;color:#181a1f;">
              <h2 style="margin-bottom:8px;">Verify your email</h2>
              <p>Use the code below to verify your email address for FriendsFlow:</p>
              <div style="font-size:28px;font-weight:700;letter-spacing:6px;padding:14px 18px;background:#f7f6f2;border:1px solid #e2dfd7;border-radius:8px;display:inline-block;margin:12px 0;">${otp}</div>
              <p style="font-size:13px;color:#5c616b;">This code expires in ${expiresMinutes} minutes. Never share it with anyone.</p>
            </div>`,
          },
          {
            headers: {
              'api-key': apiKey,
              'Content-Type': 'application/json',
              Accept: 'application/json',
            },
            timeout: 10000,
          },
        );
        return { sent: true };
      } catch (err) {
        const classified = classifyBrevoError(err, 'email');
        logger?.warn('Brevo email OTP delivery failed', {
          code: classified.code,
          upstreamStatus: err?.response?.status,
        });
        return { sent: false, ...classified };
      }
    },

    sendSmsOtp: async ({ recipientPhone, otp, expiresMinutes = 5 }) => {
      if (!isSmsConfigured()) {
        return {
          sent: false,
          code: 'BREVO_NOT_CONFIGURED',
          message: 'Brevo SMS delivery is not configured on the server.',
        };
      }

      try {
        await httpClient.post(
          BREVO_SMS_URL,
          {
            sender: smsSender,
            recipient: recipientPhone,
            content: `Your FriendsFlow verification code is ${otp}. Expires in ${expiresMinutes} minutes.`,
            type: 'transactional',
          },
          {
            headers: {
              'api-key': apiKey,
              'Content-Type': 'application/json',
              Accept: 'application/json',
            },
            timeout: 10000,
          },
        );
        return { sent: true };
      } catch (err) {
        const classified = classifyBrevoError(err, 'SMS');
        logger?.warn('Brevo SMS OTP delivery failed', {
          code: classified.code,
          upstreamStatus: err?.response?.status,
        });
        return { sent: false, ...classified };
      }
    },
  };
};

module.exports = {
  createBrevoClient,
  BREVO_EMAIL_URL,
  BREVO_SMS_URL,
};
