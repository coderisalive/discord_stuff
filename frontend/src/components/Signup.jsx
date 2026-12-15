import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useNavigate, Link } from 'react-router-dom';
import ThemeToggle from './ThemeToggle';

const Signup = () => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [recoveryPassphrase, setRecoveryPassphrase] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  
  const { signupWithE2EE } = useAuth();
  const navigate = useNavigate();

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (recoveryPassphrase.length < 8) {
      setError('Recovery passphrase must be at least 8 characters.');
      return;
    }

    setError('');
    setLoading(true);
    try {
      await signupWithE2EE(email, password, name, recoveryPassphrase);
      navigate('/');
    } catch (err) {
      setError('Failed to create account. ' + err.message);
      console.error(err);
    }
    setLoading(false);
  };

  return (
    <div className="auth-split-shell">
      <aside className="auth-aside">
        <div className="auth-brand-row">
          <div className="auth-brand-id">
            <img src="/logo.png" alt="BIT-CHATHUB" width="32" height="32" />
            <span>BIT-CHATHUB</span>
          </div>
        </div>

        <div className="auth-editorial">
          <div className="auth-kicker">New Workspace</div>
          <h1>Keys stay on your device. Only you hold the recovery phrase.</h1>
          <p>
            When you register, your browser creates a P-256 identity keypair locally. Your recovery
            passphrase wraps a backup copy so you can restore older conversations on a new laptop.
          </p>

          <div className="auth-preview-panel">
            <div className="auth-preview-header">
              <span>Identity setup</span>
              <span className="mono-text">PBKDF2-SHA256</span>
            </div>
            <div className="auth-preview-messages">
              <div className="auth-preview-bubble in">
                Choose a short display name and an email. You get a shareable Chat ID automatically.
              </div>
              <div className="auth-preview-bubble out">
                No plaintext private keys ever leave this browser.
              </div>
            </div>
          </div>
        </div>

        <div className="auth-trust-notes">
          <span>Ephemeral 48h media auto-cleanup</span>
          <span>Live peer screen sharing</span>
        </div>
      </aside>

      <main className="auth-main">
        <div className="auth-main-topbar">
          <ThemeToggle />
        </div>

        <div className="auth-card">
          <h2>Create account</h2>
          <p>Set up your profile and encryption recovery key.</p>

          {error && <div className="alert alert-error">{error}</div>}

          <form onSubmit={handleSubmit}>
            <div className="form-group">
              <label htmlFor="signup-name">Full Name</label>
              <input
                id="signup-name"
                type="text"
                placeholder="Alex Rivera"
                value={name}
                onChange={(e) => setName(e.target.value)}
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
              <label htmlFor="signup-password">Password</label>
              <input
                id="signup-password"
                type="password"
                placeholder="At least 6 characters"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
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
                Keep this phrase somewhere safe.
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

            <button type="submit" className="btn btn-primary" style={{ marginTop: '20px' }} disabled={loading}>
              {loading ? 'Creating account...' : 'Sign up'}
            </button>
          </form>

          <div className="auth-footer">
            Already have an account? <Link to="/login">Login</Link>
          </div>
        </div>
      </main>
    </div>
  );
};

export default Signup;
