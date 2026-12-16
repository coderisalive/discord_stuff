import React from 'react';

const ChatInfoModal = ({ chat, onClose }) => {
  if (!chat) return null;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" style={{ maxWidth: '360px', textAlign: 'center', padding: '28px', position: 'relative' }} onClick={e => e.stopPropagation()}>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close" style={{ position: 'absolute', top: '14px', right: '14px' }}>
          <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>
        </button>
        <img
          src={chat.avatar || `https://api.dicebear.com/7.x/avataaars/svg?seed=${chat.name || 'Chat'}`}
          alt={chat.name}
          style={{ width: '112px', height: '112px', borderRadius: '50%', marginBottom: '16px', border: '2px solid var(--accent)' }}
        />
        <h2 style={{ marginBottom: '8px', wordBreak: 'break-word' }}>{chat.name}</h2>
        {chat.chatId && (
          <p className="mono-text" style={{ color: 'var(--accent)', marginBottom: '8px', fontSize: '14px', wordBreak: 'break-word' }}>
            {chat.chatId}
          </p>
        )}
        {chat.accountVisibility && (
          <span className={`visibility-pill ${chat.accountVisibility === 'private' ? 'private' : 'public'}`}>
            {chat.accountVisibility === 'private' ? 'Private Account' : 'Public Account'}
          </span>
        )}
      </div>
    </div>
  );
};

export default ChatInfoModal;
