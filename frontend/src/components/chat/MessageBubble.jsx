import React from 'react';
import TicTacToe from '../TicTacToe';
import NumberGuess from '../NumberGuess';

const isSafeMediaUrl = (rawUrl) => {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl, window.location.origin);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'blob:';
  } catch {
    return false;
  }
};

const isOnlyEmoji = (str) => {
  if (!str) return false;
  const emojiRegex =
    /^(\u00a9|\u00ae|[\u2000-\u3300]|\ud83c[\ud000-\udfff]|\ud83d[\ud000-\udfff]|\ud83e[\ud000-\udfff]| )+$/;
  return emojiRegex.test(str.trim());
};

const MessageBubble = ({
  message: m,
  isMine,
  isGroup,
  isMenuOpen,
  menuRef,
  socket,
  currentUid,
  onToggleMenu,
  onDeleteForMe,
  onDeleteForEveryone,
  onOpenViewOnce,
  onJoinGame,
  onJoinWatchParty,
  onJoinScreenShare,
}) => (
  <div className={`message-wrapper ${isMine ? 'sent' : 'received'}`}>
    <div className={`message-bubble ${m.messageType === 'sticker' || m.messageType === 'gif' ? 'media-bubble' : ''}`}>
      {isGroup && !isMine && (
        <div style={{ fontSize: '11px', fontWeight: '700', color: '#53bdeb', marginBottom: '4px' }}>
          {m.senderName}
        </div>
      )}

      <button
        type="button"
        className="message-dropdown-trigger"
        aria-label="Message options"
        onClick={(e) => {
          e.stopPropagation();
          onToggleMenu(m.id);
        }}
      >
        <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
          <path d="M7 10l5 5 5-5z" />
        </svg>
      </button>

      {isMenuOpen && (
        <div className="message-options-menu" ref={menuRef}>
          <button type="button" onClick={() => onDeleteForMe(m.id)}>
            Delete for me
          </button>
          {isMine && (
            <button type="button" className="delete-btn" onClick={() => onDeleteForEveryone(m.id)}>
              Delete for everyone
            </button>
          )}
        </div>
      )}

      {m.messageType === 'sticker' && isSafeMediaUrl(m.stickerUrl) && (
        <div className="sticker-display">
          <img src={m.stickerUrl} alt="Sticker" style={{ width: '100%', height: '100%' }} />
        </div>
      )}

      {m.messageType === 'gif' && isSafeMediaUrl(m.stickerUrl || m.imageUrl) && (
        <div className="gif-display-container">
          <img src={m.stickerUrl || m.imageUrl} alt="GIF" className="gif-display" />
        </div>
      )}

      {m.imageUrl && (
        <div className="message-image-container" style={{ marginBottom: '8px' }}>
          {m.isViewOnce ? (
            m.isOpened ? (
              <div className="view-once-opened">
                <span>Photo Viewed</span>
              </div>
            ) : (
              <div className="view-once-placeholder" onClick={() => onOpenViewOnce(m)}>
                <div className="view-once-icon">1</div>
                <span>View Photo</span>
              </div>
            )
          ) : isSafeMediaUrl(m.imageUrl) ? (
            <img
              src={m.imageUrl}
              alt="Shared"
              style={{ maxWidth: '100%', borderRadius: '8px', cursor: 'pointer', display: 'block' }}
              onClick={() => window.open(m.imageUrl, '_blank', 'noopener,noreferrer')}
            />
          ) : null}
        </div>
      )}

      {m.audioUrl && isSafeMediaUrl(m.audioUrl) && (
        <div className="message-audio-container" style={{ marginBottom: '8px' }}>
          <audio src={m.audioUrl} controls style={{ maxWidth: '240px', height: '36px' }} />
        </div>
      )}

      {m.text && (
        <div className="message-text">
          {m.isViewOnce && m.isOpened ? (
            <div className="view-once-opened">
              <span>Message Viewed</span>
            </div>
          ) : (
            <>
              <p className={isOnlyEmoji(m.text) ? 'large-emoji-msg' : ''}>{m.text}</p>
              {m.isViewOnce && !m.isOpened && (
                <div className="view-once-indicator" title="View Once Message">
                  1
                </div>
              )}
            </>
          )}
        </div>
      )}

      {m.type === 'game_invite' && (
        <div className="game-invite-card">
          <div className="game-invite-header">
            <span className="game-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="2" y="6" width="20" height="12" rx="4" />
                <path d="M6 12h4M8 10v4M15 11h.01M18 13h.01" />
              </svg>
            </span>
            <div className="game-invite-info">
              <p className="game-invite-title">Game Invitation</p>
              <p className="game-invite-desc">
                {m.gameType === 'tictactoe'
                  ? 'Tic-Tac-Toe'
                  : m.gameType === 'numberguess'
                    ? 'Number Guess'
                    : m.text?.replace('Join my game of ', '').replace('!', '')}
              </p>
            </div>
          </div>
          <button
            type="button"
            className="game-join-btn"
            onClick={() => onJoinGame(m.gameId, m.gameType)}
          >
            Join &amp; Play
          </button>
        </div>
      )}

      {m.type === 'game' && m.text?.includes('Tic-Tac-Toe') && (
        <div className="inline-game-container">
          <TicTacToe gameId={m.gameId} socket={socket} currentUserId={currentUid} />
        </div>
      )}

      {m.type === 'game' && m.text?.includes('secret number') && (
        <div className="inline-game-container">
          <NumberGuess gameId={m.gameId} socket={socket} onGameEnd={() => {}} />
        </div>
      )}

      {m.type === 'watch_party_invite' && (
        <div className="game-invite-card">
          <div className="game-invite-header">
            <span className="game-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="2" y="4" width="20" height="16" rx="2" />
                <polygon points="10 9 16 12 10 15 10 9" fill="currentColor" stroke="none" />
              </svg>
            </span>
            <div className="game-invite-info">
              <p className="game-invite-title">Movie Watch Party</p>
              <p className="game-invite-desc mono-text">Room Code: {m.roomCode || m.roomId}</p>
            </div>
          </div>
          {onJoinWatchParty && (
            <button
              type="button"
              className="game-join-btn"
              onClick={() => onJoinWatchParty({ roomId: m.roomId, roomCode: m.roomCode })}
            >
              Join Watch Party
            </button>
          )}
        </div>
      )}

      {m.type === 'screen_share_invite' && (
        <div className="game-invite-card">
          <div className="game-invite-header">
            <span className="game-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="2" y="3" width="20" height="14" rx="2" />
                <path d="M8 21h8M12 17v4" />
              </svg>
            </span>
            <div className="game-invite-info">
              <p className="game-invite-title">Live Screen Share</p>
              <p className="game-invite-desc">Tap View Screen Share to watch live</p>
            </div>
          </div>
          {onJoinScreenShare && (
            <button
              type="button"
              className="game-join-btn"
              onClick={() => onJoinScreenShare(m.roomId)}
            >
              View Screen Share
            </button>
          )}
        </div>
      )}

      <div className="message-status">
        <span className="message-time">{m.time}</span>
        {isMine && (
          <span className="read-receipt">
            <svg viewBox="0 0 24 24" width="16" height="16" fill={m.seen ? 'var(--status-info)' : 'var(--text-secondary)'}>
              <path d="M18 7l-1.41-1.41-6.34 6.34 1.41 1.41L18 7zm4.24-1.41L11.66 16.17 7.48 12l-1.41 1.41L11.66 19l12-12-1.42-1.41zM1 12l1.41-1.41L7.4 15.58 6 17 1 12z" />
            </svg>
          </span>
        )}
      </div>
    </div>
  </div>
);

export default MessageBubble;
