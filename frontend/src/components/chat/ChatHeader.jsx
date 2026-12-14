import React, { useRef, useState, useEffect } from 'react';

const ChatHeader = ({
  chat,
  isGroup,
  isOnline,
  showSearch,
  onToggleSearch,
  onBack,
  onStartVoiceCall,
  onStartVideoCall,
  onStartWatchParty,
  onStartScreenShare,
  onOpenGroupInfo,
  onOpenChatInfo,
  onOpenAddMember,
  onClearChat,
}) => {
  const [showDropdown, setShowDropdown] = useState(false);
  const dropdownRef = useRef(null);

  useEffect(() => {
    const onOutside = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setShowDropdown(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  return (
    <div className="chat-header">
      <div className="header-left">
        <button type="button" className="icon-btn mobile-back-btn" onClick={onBack} title="Back">
          <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor">
            <path d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z" />
          </svg>
        </button>
        <img
          src={
            chat.avatar ||
            `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(chat.name || 'Chat')}`
          }
          alt={chat.name}
          className="header-avatar"
          style={{ cursor: 'pointer' }}
          onClick={() => (isGroup ? onOpenGroupInfo() : onOpenChatInfo())}
          title="View Info"
        />
        <div
          className="header-info"
          onClick={() => (isGroup ? onOpenGroupInfo() : onOpenChatInfo())}
          style={{ cursor: 'pointer' }}
        >
          <span className="header-name">{chat.name}</span>
          {!isGroup && (
            <span style={{ fontSize: '11px', color: isOnline ? 'var(--accent)' : 'var(--text-secondary)' }}>
              {isOnline ? 'online' : 'offline'}
            </span>
          )}
        </div>
      </div>

      <div className="header-right" style={{ position: 'relative' }}>
        {!isGroup && (
          <>
            <button type="button" className="icon-btn" onClick={onStartVoiceCall} title="Voice Call">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
                <path d="M20.01 15.38c-1.23 0-2.42-.2-3.53-.56a.977.977 0 0 0-1.01.24l-2.2 2.2a15.045 15.045 0 0 1-6.59-6.59l2.2-2.21a.96.96 0 0 0 .25-1.01c-.36-1.11-.56-2.3-.56-3.53 0-.55-.45-1-1-1H3.5c-.55 0-1 .45-1 1 0 9.39 7.61 17 17 17 .55 0 1-.45 1-1v-3.5c0-.55-.45-1-1-1z" />
              </svg>
            </button>
            <button type="button" className="icon-btn" onClick={onStartVideoCall} title="Video Call">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
                <path d="M17 10.5V7c0-.55-.45-1-1-1H4c-.55 0-1 .45-1 1v10c0 .55.45 1 1 1h12c.55 0 1-.45 1-1v-3.5l4 4v-11l-4 4z" />
              </svg>
            </button>
            {onStartScreenShare && (
              <button
                type="button"
                className="icon-btn"
                onClick={onStartScreenShare}
                title="Live Screen Share"
              >
                <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
                  <path d="M21 3H3c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h7v2H8v2h8v-2h-2v-2h7c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm0 14H3V5h18v12z" />
                </svg>
              </button>
            )}
          </>
        )}

        {onStartWatchParty && (
          <button
            type="button"
            className="icon-btn"
            onClick={onStartWatchParty}
            title="Watch Party"
          >
            <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
              <path d="M18 4l2 4h-3l-2-4h-2l2 4h-3l-2-4H8l2 4H7L5 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V4h-4z" />
            </svg>
          </button>
        )}

        <button
          type="button"
          className={`icon-btn ${showSearch ? 'active' : ''}`}
          onClick={onToggleSearch}
          title="Search Messages"
        >
          <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
            <path d="M15.5 14h-.79l-.28-.27A6.471 6.471 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z" />
          </svg>
        </button>

        <div ref={dropdownRef} style={{ display: 'inline-block' }}>
          <button type="button" className="icon-btn" onClick={() => setShowDropdown((p) => !p)} title="Menu">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
              <path d="M12 8c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0 2c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z" />
            </svg>
          </button>
          {showDropdown && (
            <div
              style={{
                position: 'absolute',
                top: '100%',
                right: 0,
                background: 'var(--bg)',
                borderRadius: '8px',
                boxShadow: '0 4px 12px rgba(0,0,0,0.5)',
                zIndex: 100,
                minWidth: '160px',
                overflow: 'hidden',
                border: '1px solid var(--border)',
              }}
            >
              <button
                type="button"
                style={{ width: '100%', padding: '12px 16px', textAlign: 'left', background: 'none', border: 'none', borderBottom: '1px solid var(--border)', color: 'white', cursor: 'pointer', fontSize: '14px' }}
                onClick={() => {
                  onToggleSearch();
                  setShowDropdown(false);
                }}
              >
                Search
              </button>
              {isGroup ? (
                <>
                  <button
                    type="button"
                    style={{ width: '100%', padding: '12px 16px', textAlign: 'left', background: 'none', border: 'none', borderBottom: '1px solid var(--border)', color: 'white', cursor: 'pointer', fontSize: '14px' }}
                    onClick={() => {
                      onOpenAddMember();
                      setShowDropdown(false);
                    }}
                  >
                    Add Member
                  </button>
                  <button
                    type="button"
                    style={{ width: '100%', padding: '12px 16px', textAlign: 'left', background: 'none', border: 'none', borderBottom: '1px solid var(--border)', color: 'white', cursor: 'pointer', fontSize: '14px' }}
                    onClick={() => {
                      onOpenGroupInfo();
                      setShowDropdown(false);
                    }}
                  >
                    Group Info
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  style={{ width: '100%', padding: '12px 16px', textAlign: 'left', background: 'none', border: 'none', borderBottom: '1px solid var(--border)', color: 'white', cursor: 'pointer', fontSize: '14px' }}
                  onClick={() => {
                    onOpenChatInfo();
                    setShowDropdown(false);
                  }}
                >
                  Chat Info
                </button>
              )}
              <button
                type="button"
                style={{ width: '100%', padding: '12px 16px', textAlign: 'left', background: 'none', border: 'none', color: '#ff6b6b', cursor: 'pointer', fontSize: '14px' }}
                onClick={() => {
                  setShowDropdown(false);
                  onClearChat();
                }}
              >
                Clear Chat
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default ChatHeader;
