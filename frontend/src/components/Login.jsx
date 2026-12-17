import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useNavigate, Link } from 'react-router-dom';
import ThemeToggle from './ThemeToggle';

const Login = () => {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  
  const { login } = useAuth();
  const navigate = useNavigate();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await login(identifier, password);
      navigate('/');
    } catch (err) {
      const code = err?.code || '';
      if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
        setError('Invalid email/Chat ID or password. If this is a new Firebase project, sign up first.');
      } else {
        setError(err?.message || 'Failed to login. Please check your credentials.');
      }
      if (import.meta.env.DEV) {
        console.error(err);
      }
    }
    setLoading(false);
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
          <div className="auth-kicker">Encrypted Conversations</div>
          <h1>Private rooms for chat, local cinema, and screen sharing.</h1>
          <p>
            Talk one-on-one or with a group, share files over WebRTC, and stay in sync during movie
            nights without sending raw video through chat servers.
          </p>

          <div className="auth-preview-panel" aria-hidden="true">
            <div className="auth-preview-header">
              <span className="mono-text">room #84a2</span>
              <span>End-to-end encrypted</span>
            </div>
            <div className="auth-preview-messages">
              <div className="auth-preview-bubble in">
                Ready whenever you are. Checksum matched on the local copy.
              </div>
              <div className="auth-preview-bubble out">
                Starting playback now. Drift sits under 120ms.
              </div>
            </div>
          </div>
        </div>

        <div className="auth-trust-notes">
          <span>P-256 ECDH message keys</span>
          <span>SHA-256 file verification</span>
          <span>Cross-device passphrase recovery</span>
        </div>
      </aside>

      <main className="auth-main">
        <div className="auth-main-topbar">
          <ThemeToggle />
        </div>

        <div className="auth-card">
          <h2>Sign in</h2>
          <p>Enter your email or Chat ID to open your workspace.</p>

          {error && <div className="alert alert-error">{error}</div>}

          <form onSubmit={handleSubmit}>
            <div className="form-group">
              <label htmlFor="login-identifier">Email or Chat ID</label>
              <input
                id="login-identifier"
                type="text"
                placeholder="name@example.com or alex@1234"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                required
              />
            </div>
            <div className="form-group">
              <label htmlFor="login-password">Password</label>
              <input
                id="login-password"
                type="password"
                placeholder="Enter your password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? 'Logging in...' : 'Login'}
            </button>
          </form>

          <div className="auth-footer">
            Need an account? <Link to="/signup">Create one</Link>
          </div>
        </div>
      </main>
    </div>
  );
};

export default Login;
