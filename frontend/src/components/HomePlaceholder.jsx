import React from 'react';
import ThemeToggle from './ThemeToggle';

const HomePlaceholder = () => {
  return (
    <div className="home-placeholder">
      <div className="home-placeholder-topbar">
        <ThemeToggle />
      </div>

      <div className="placeholder-content">
        <div className="brand-mark">
          <img
            className="brand-logo"
            src="/logo.png"
            alt="FriendsFlow"
            width="52"
            height="52"
          />
          <span className="home-eyebrow">Workspace</span>
        </div>

        <h1>FriendsFlow</h1>
        <p>
          Pick a conversation from the left rail, start a voice or video call, or open a Watch
          Party room with friends. Messages encrypt on your device before they are sent.
        </p>

        <div className="home-capabilities">
          <div className="home-capability-item">
            <h3>Private chat and View-Once</h3>
            <p>End-to-end encrypted direct and group threads with 48-hour media expiry.</p>
          </div>
          <div className="home-capability-item">
            <h3>Watch Party and Screen Share</h3>
            <p>Verified local movie playback and peer-to-peer live screen broadcasts.</p>
          </div>
        </div>
      </div>

      <div className="encryption-footer">
        <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true">
          <path d="M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zM9 6c0-1.66 1.34-3 3-3s3 1.34 3 3v2H9V6zm9 14H6V10h12v10zm-6-3c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2z" />
        </svg>
        <span>End-to-end encrypted with local device keys</span>
      </div>
    </div>
  );
};

export default HomePlaceholder;
