import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useNavigate, Link } from 'react-router-dom';
import ThemeToggle from './ThemeToggle';

const INDIAN_MOBILE_10_REGEX = /^[6-9]\d{9}$/;

const normalizeIndianMobileInput = (val) => {
  const digits = val.trim().replace(/\D/g, '');
  let mobile10 = digits;
  if (digits.length === 12 && digits.startsWith('91')) {
    mobile10 = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    mobile10 = digits.slice(1);
  }
  if (!INDIAN_MOBILE_10_REGEX.test(mobile10)) {
    return { valid: false, e164: '' };
  }
  return { valid: true, e164: `+91${mobile10}` };
};

const formatCountdown = (seconds) => {
  const s = Math.max(0, Number(seconds) || 0);
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
};

const Signup = () => {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [recoveryPassphrase, setRecoveryPassphrase] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  // Dual OTP Verification state
  const [otpSession, setOtpSession] = useState(null);
  const [emailOtp, setEmailOtp] = useState('');
  const [mobileOtp, setMobileOtp] = useState('');
  const [emailVerified, setEmailVerified] = useState(false);
  const [phoneVerified, setPhoneVerified] = useState(false);
  const [verifyingChannel, setVerifyingChannel] = useState(null);
  const [resendingChannel, setResendingChannel] = useState(null);
  const [emailError, setEmailError] = useState('');
  const [mobileError, setMobileError] = useState('');
  const [emailCooldown, setEmailCooldown] = useState(0);
  const [smsCooldown, setSmsCooldown] = useState(0);
  const [expiresInSec, setExpiresInSec] = useState(0);

  const {
    requestSignupOtps,
    verifySignupEmailOtp,
    verifySignupMobileOtp,
    resendSignupOtp,
    completeVerifiedSignup,
  } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (!otpSession) return undefined;
    const interval = setInterval(() => {
      setEmailCooldown((s) => (s > 0 ? s - 1 : 0));
      setSmsCooldown((s) => (s > 0 ? s - 1 : 0));
      setExpiresInSec((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => clearInterval(interval);
  }, [otpSession]);

  const handleRequestOtps = async (e) => {
    e.preventDefault();
    if (loading) return;
    const cleanName = fullName.trim();
    const cleanEmail = email.trim().toLowerCase();
    const phone = normalizeIndianMobileInput(mobileNumber);

    if (!cleanName) {
      setError('Full name is required.');
      return;
    }
    if (!phone.valid) {
      setError('Enter a valid 10-digit Indian mobile number (for example 9876543210 or +919876543210).');
      return;
    }
    const cleanPhone = phone.e164;
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    if (recoveryPassphrase.length < 8) {
      setError('Recovery passphrase must be at least 8 characters.');
      return;
    }

    setError('');
    setEmailError('');
    setMobileError('');
    setLoading(true);
    try {
      const res = await requestSignupOtps({
        fullName: cleanName,
        email: cleanEmail,
        mobileNumber: cleanPhone,
        password,
        confirmPassword,
      });

      setOtpSession(res);
      setEmailVerified(false);
      setPhoneVerified(false);
      setEmailOtp('');
      setMobileOtp('');
      setEmailCooldown(res.emailStatus?.cooldownRemainingSeconds ?? 0);
      setSmsCooldown(res.smsStatus?.cooldownRemainingSeconds ?? 0);
      setExpiresInSec(res.expiresInSeconds ?? 900);

      if (res.emailStatus && !res.emailStatus.sent) {
        setEmailError(res.emailStatus.error || 'Failed to send email OTP.');
      }
      if (res.smsStatus && !res.smsStatus.sent) {
        setMobileError(res.smsStatus.error || 'Failed to send SMS OTP.');
      }
    } catch (err) {
      setError(err?.message || 'Could not start verification. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyChannel = async (channel) => {
    if (!otpSession?.sessionId || verifyingChannel) return;
    const code = (channel === 'email' ? emailOtp : mobileOtp).trim();
    if (!/^\d{6}$/.test(code)) {
      if (channel === 'email') setEmailError('Enter the 6-digit email code.');
      else setMobileError('Enter the 6-digit mobile code.');
      return;
    }

    setVerifyingChannel(channel);
    if (channel === 'email') setEmailError('');
    else setMobileError('');

    try {
      const res =
        channel === 'email'
          ? await verifySignupEmailOtp({ sessionId: otpSession.sessionId, otp: code })
          : await verifySignupMobileOtp({ sessionId: otpSession.sessionId, otp: code });

      setEmailVerified(Boolean(res.emailVerified));
      setPhoneVerified(Boolean(res.phoneVerified));
    } catch (err) {
      const msg = err?.message || 'Verification failed.';
      if (channel === 'email') setEmailError(msg);
      else setMobileError(msg);
    } finally {
      setVerifyingChannel(null);
    }
  };

  const handleResend = async (channel) => {
    if (!otpSession?.sessionId || resendingChannel) return;
    setResendingChannel(channel);
    if (channel === 'email') setEmailError('');
    else setMobileError('');

    try {
      const res = await resendSignupOtp({ sessionId: otpSession.sessionId, channel });
      if (channel === 'email') {
        setEmailVerified(Boolean(res.emailVerified));
        setEmailOtp('');
        setEmailCooldown(res.emailStatus?.cooldownRemainingSeconds ?? 60);
        if (res.emailStatus && !res.emailStatus.sent) {
          setEmailError(res.emailStatus.error || 'Could not resend email code.');
        }
      } else {
        setPhoneVerified(Boolean(res.phoneVerified));
        setMobileOtp('');
        setSmsCooldown(res.smsStatus?.cooldownRemainingSeconds ?? 60);
        if (res.smsStatus && !res.smsStatus.sent) {
          setMobileError(res.smsStatus.error || 'Could not resend SMS code.');
        }
      }
      setExpiresInSec(res.expiresInSeconds ?? 900);
    } catch (err) {
      const msg = err?.message || 'Could not resend verification code.';
      if (channel === 'email') setEmailError(msg);
      else setMobileError(msg);
    } finally {
      setResendingChannel(null);
    }
  };

  const handleCompleteSignup = async () => {
    if (!otpSession?.sessionId || !emailVerified || !phoneVerified) return;
    setError('');
    setLoading(true);
    try {
      await completeVerifiedSignup({
        sessionId: otpSession.sessionId,
        password,
        recoveryPassphrase,
      });
      navigate('/');
    } catch (err) {
      setError(err?.message || 'Could not complete signup.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-split-shell">
      <aside className="auth-aside">
        <div className="auth-brand-row">
          <div className="auth-brand-id">
            <img src="/logo.png" alt="FriendsFlow" width="32" height="32" />
            <span>FriendsFlow</span>
          </div>
        </div>

        <div className="auth-editorial">
          <div className="auth-kicker">New Workspace</div>
          <h1>Verified email and mobile identity with local E2EE keys.</h1>
          <p>
            Every new account verifies both email and phone through independent 6-digit codes
            before activation. Your private chat keys stay encrypted on your devices.
          </p>

          <div className="auth-preview-panel">
            <div className="auth-preview-header">
              <span>Account defaults</span>
              <span className="mono-text">Public default</span>
            </div>
            <div className="auth-preview-messages">
              <div className="auth-preview-bubble in">
                Visibility: Public (switch to Private anytime). One lifetime ChatID rename included.
              </div>
              <div className="auth-preview-bubble out">
                Email and phone discovery off by default. Recovery phrase stored encrypted only.
              </div>
            </div>
          </div>
        </div>

        <div className="auth-trust-notes">
          <span>Email + DiOTP SMS verification</span>
          <span>PBKDF2-SHA256 key backup</span>
        </div>
      </aside>

      <main className="auth-main">
        <div className="auth-main-topbar">
          <ThemeToggle />
        </div>

        <div className="auth-card">
          {!otpSession ? (
            <>
              <h2>Create account</h2>
              <p>Verify your email and mobile number to activate your account.</p>

              {error && <div className="alert alert-error">{error}</div>}

              <form onSubmit={handleRequestOtps}>
                <div className="form-group">
                  <label htmlFor="signup-name">Full Name</label>
                  <input
                    id="signup-name"
                    type="text"
                    placeholder="Alex Rivera"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    required
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="signup-email">Email Address</label>
                  <input
                    id="signup-email"
                    type="email"
                    placeholder="alex@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="signup-phone">Mobile Number (India +91 / 10-digit)</label>
                  <input
                    id="signup-phone"
                    type="tel"
                    placeholder="9876543210 or +919876543210"
                    value={mobileNumber}
                    onChange={(e) => setMobileNumber(e.target.value)}
                    required
                  />
                </div>

                <div className="form-row-split">
                  <div className="form-group">
                    <label htmlFor="signup-password">Password</label>
                    <input
                      id="signup-password"
                      type="password"
                      placeholder="Min 6 characters"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                    />
                  </div>

                  <div className="form-group">
                    <label htmlFor="signup-confirm-password">Confirm Password</label>
                    <input
                      id="signup-confirm-password"
                      type="password"
                      placeholder="Repeat password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      required
                    />
                  </div>
                </div>

                <div className="form-group recovery-backup-box">
                  <label htmlFor="signup-recovery" className="recovery-backup-label">
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">
                      <path d="M12 1L3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4zm-1 6h2v2h-2V7zm0 4h2v6h-2v-6z" />
                    </svg>
                    Security Recovery Passphrase
                  </label>
                  <p className="recovery-backup-hint">
                    Used to restore your encrypted chat history if you sign in from a different browser.
                  </p>
                  <input
                    id="signup-recovery"
                    type="password"
                    placeholder="Min 8 characters"
                    value={recoveryPassphrase}
                    onChange={(e) => setRecoveryPassphrase(e.target.value)}
                    required
                  />
                </div>

                <button type="submit" className="btn btn-primary" style={{ marginTop: '16px' }} disabled={loading}>
                  {loading ? 'Sending codes...' : 'Send Verification Codes'}
                </button>
              </form>
            </>
          ) : (
            <div className="otp-verification-stack">
              <div className="privacy-section-head">
                <h2>Verify email &amp; mobile</h2>
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ padding: '4px 10px', fontSize: '12px' }}
                  onClick={() => {
                    setOtpSession(null);
                    setError('');
                  }}
                >
                  Edit details
                </button>
              </div>
              <p style={{ color: 'var(--text-secondary)', fontSize: '14px', marginBottom: '12px' }}>
                Verify both codes below in either order to activate your account.
              </p>

              <div className={`otp-expiry-banner ${expiresInSec === 0 ? 'expired' : ''}`}>
                {expiresInSec > 0
                  ? `Codes expire in ${formatCountdown(expiresInSec)}`
                  : 'Verification codes expired. Request a new code below.'}
              </div>

              {otpSession.partialDelivery && (
                <div className="alert alert-error" style={{ marginBottom: '12px' }}>
                  One delivery channel failed. Check the status below and retry the failed channel.
                </div>
              )}

              {error && <div className="alert alert-error">{error}</div>}

              {/* Email OTP Section */}
              <div className="otp-channel-card">
                <div className="privacy-section-head">
                  <div>
                    <div className="otp-channel-title">Email Verification</div>
                    <div className="mono-text wp-hint-text">
                      {otpSession.emailStatus?.maskedTarget}
                    </div>
                  </div>
                  <span className={`otp-status-pill ${emailVerified ? 'verified' : 'pending'}`}>
                    {emailVerified ? 'Verified' : 'Pending'}
                  </span>
                </div>

                {emailError && <div className="wp-alert-text">{emailError}</div>}

                {!emailVerified && (
                  <>
                    <div className="otp-verify-row">
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        className="form-control mono-text"
                        placeholder="6-digit email code"
                        aria-label="Email OTP"
                        value={emailOtp}
                        onChange={(e) => setEmailOtp(e.target.value.replace(/\D/g, ''))}
                      />
                      <button
                        type="button"
                        className="btn-primary"
                        style={{ width: 'auto', padding: '10px 14px' }}
                        disabled={verifyingChannel === 'email' || emailOtp.length !== 6}
                        onClick={() => handleVerifyChannel('email')}
                      >
                        {verifyingChannel === 'email' ? 'Checking...' : 'Verify Email'}
                      </button>
                    </div>
                    <div className="otp-resend-row">
                      <button
                        type="button"
                        className="btn-secondary"
                        style={{ padding: '5px 10px', fontSize: '12px' }}
                        disabled={emailCooldown > 0 || resendingChannel === 'email'}
                        onClick={() => handleResend('email')}
                      >
                        {resendingChannel === 'email'
                          ? 'Sending...'
                          : emailCooldown > 0
                            ? `Resend Email OTP (${emailCooldown}s)`
                            : 'Resend Email OTP'}
                      </button>
                    </div>
                  </>
                )}
              </div>

              {/* Mobile OTP Section */}
              <div className="otp-channel-card">
                <div className="privacy-section-head">
                  <div>
                    <div className="otp-channel-title">Mobile Verification</div>
                    <div className="mono-text wp-hint-text">
                      {otpSession.smsStatus?.maskedTarget}
                    </div>
                  </div>
                  <span className={`otp-status-pill ${phoneVerified ? 'verified' : 'pending'}`}>
                    {phoneVerified ? 'Verified' : 'Pending'}
                  </span>
                </div>

                {mobileError && <div className="wp-alert-text">{mobileError}</div>}

                {!phoneVerified && (
                  <>
                    <div className="otp-verify-row">
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        className="form-control mono-text"
                        placeholder="6-digit SMS code"
                        aria-label="Mobile OTP"
                        value={mobileOtp}
                        onChange={(e) => setMobileOtp(e.target.value.replace(/\D/g, ''))}
                      />
                      <button
                        type="button"
                        className="btn-primary"
                        style={{ width: 'auto', padding: '10px 14px' }}
                        disabled={verifyingChannel === 'sms' || mobileOtp.length !== 6}
                        onClick={() => handleVerifyChannel('sms')}
                      >
                        {verifyingChannel === 'sms' ? 'Checking...' : 'Verify Mobile'}
                      </button>
                    </div>
                    <div className="otp-resend-row">
                      <button
                        type="button"
                        className="btn-secondary"
                        style={{ padding: '5px 10px', fontSize: '12px' }}
                        disabled={smsCooldown > 0 || resendingChannel === 'sms'}
                        onClick={() => handleResend('sms')}
                      >
                        {resendingChannel === 'sms'
                          ? 'Sending...'
                          : smsCooldown > 0
                            ? `Resend SMS OTP (${smsCooldown}s)`
                            : 'Resend SMS OTP'}
                      </button>
                    </div>
                  </>
                )}
              </div>

              <button
                type="button"
                className="btn btn-primary"
                disabled={!emailVerified || !phoneVerified || loading}
                onClick={handleCompleteSignup}
              >
                {loading ? 'Creating account...' : 'Complete Signup'}
              </button>
            </div>
          )}

          <div className="auth-footer">
            Already have an account? <Link to="/login">Login</Link>
          </div>
        </div>
      </main>
    </div>
  );
};

export default Signup;
