import React, { useEffect, useRef, useState } from 'react';

function getMessageSummary(message) {
  if (message.isDeleted) return 'Message deleted';
  if (message.isViewOnce) return 'View-Once media';
  if (message.text) return message.text;
  if (message.imageUrl) return 'Photo attachment';
  if (message.audioUrl) return 'Voice note';
  if (message.gifUrl) return 'GIF';
  if (message.stickerUrl) return 'Sticker';
  return 'Message';
}

export default function WatchPartyChatPanel({
  chatName,
  messages = [],
  currentUid,
  chatMode,
  unreadCount = 0,
  onChangeMode,
  onSendMessage,
}) {
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const bottomRef = useRef(null);

  useEffect(() => {
    if (chatMode !== 'minimized') {
      bottomRef.current?.scrollIntoView?.({ behavior: 'smooth' });
    }
  }, [messages.length, chatMode]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || !onSendMessage || sending) return;
    setSending(true);
    try {
      await onSendMessage({ text });
      setDraft('');
    } finally {
      setSending(false);
    }
  };

  if (chatMode === 'minimized') {
    return (
      <div className="wp-card wp-chat-panel is-minimized">
        <div className="wp-chat-header">
          <div className="wp-chat-title-group">
            <h4>Chat{chatName ? ` with ${chatName}` : ''}</h4>
            {unreadCount > 0 && (
              <span className="wp-unread-pill" aria-label={`${unreadCount} unread messages`}>
                {unreadCount} new
              </span>
            )}
          </div>
          <div className="wp-chat-actions">
            <button
              type="button"
              className="wp-icon-btn"
              onClick={() => onChangeMode('docked')}
              aria-label="Open chat"
              title="Open chat"
            >
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <polyline points="18 15 12 9 6 15" />
              </svg>
            </button>
            <button
              type="button"
              className="wp-icon-btn"
              onClick={() => onChangeMode('maximized')}
              aria-label="Maximize chat"
              title="Maximize chat"
            >
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <polyline points="15 3 21 3 21 9" />
                <polyline points="9 21 3 21 3 15" />
                <line x1="21" y1="3" x2="14" y2="10" />
                <line x1="3" y1="21" x2="10" y2="14" />
              </svg>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const recentMessages = messages.slice(-60);

  return (
    <div className={`wp-card wp-chat-panel ${chatMode === 'maximized' ? 'is-maximized' : ''}`}>
      <div className="wp-chat-header">
        <div className="wp-chat-title-group">
          <h4>Chat{chatName ? ` with ${chatName}` : ''}</h4>
          <span className="wp-hint-text">Encrypted</span>
        </div>
        <div className="wp-chat-actions">
          <button
            type="button"
            className="wp-icon-btn"
            onClick={() => onChangeMode('minimized')}
            aria-label="Minimize chat"
            title="Minimize chat"
          >
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
          </button>
          {chatMode === 'maximized' ? (
            <button
              type="button"
              className="wp-icon-btn"
              onClick={() => onChangeMode('docked')}
              aria-label="Restore chat size"
              title="Restore chat size"
            >
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <polyline points="4 14 10 14 10 20" />
                <polyline points="20 10 14 10 14 4" />
                <line x1="14" y1="10" x2="21" y2="3" />
                <line x1="3" y1="21" x2="10" y2="14" />
              </svg>
            </button>
          ) : (
            <button
              type="button"
              className="wp-icon-btn"
              onClick={() => onChangeMode('maximized')}
              aria-label="Maximize chat"
              title="Maximize chat"
            >
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <polyline points="15 3 21 3 21 9" />
                <polyline points="9 21 3 21 3 15" />
                <line x1="21" y1="3" x2="14" y2="10" />
                <line x1="3" y1="21" x2="10" y2="14" />
              </svg>
            </button>
          )}
        </div>
      </div>

      <div className="wp-chat-messages" role="log" aria-label="Watch party messages">
        {recentMessages.length === 0 ? (
          <p className="wp-hint-text" style={{ margin: 'auto 0', textAlign: 'center' }}>
            No messages yet. Send a message while watching.
          </p>
        ) : (
          recentMessages.map((msg) => {
            const isMine = msg.senderId === currentUid;
            return (
              <div key={msg.id} className={`wp-chat-msg ${isMine ? 'mine' : 'theirs'}`}>
                {!isMine && msg.senderName && (
                  <span className="wp-chat-sender">{msg.senderName}</span>
                )}
                <div className="wp-chat-bubble">{getMessageSummary(msg)}</div>
                {msg.time && <span className="wp-chat-time">{msg.time}</span>}
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {onSendMessage && (
        <form className="wp-chat-form" onSubmit={handleSubmit}>
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Message in chat..."
            aria-label="Message in Watch Party chat"
          />
          <button
            type="submit"
            className="wp-btn wp-btn-primary"
            disabled={!draft.trim() || sending}
          >
            Send
          </button>
        </form>
      )}
    </div>
  );
}
