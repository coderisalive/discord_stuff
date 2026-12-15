import React, { useState } from 'react';

const NewChatDrawer = ({ searchUsers, onSelectUser, onClose }) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [isSearching, setIsSearching] = useState(false);

  const handleUserSearch = async () => {
    if (!searchQuery.trim()) return;
    setIsSearching(true);
    const results = await searchUsers(searchQuery);
    setSearchResults(results);
    setIsSearching(false);
  };

  return (
    <div className="sidebar profile-sidebar">
      <div className="profile-header">
        <button type="button" className="icon-btn" onClick={onClose}>
          <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor">
            <path d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z" />
          </svg>
        </button>
        <h2>New Chat</h2>
      </div>

      <div className="search-container" style={{ padding: '20px' }}>
        <div className="search-bar">
          <input
            type="text"
            placeholder="Search by Chat ID (e.g. name@1234)"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleUserSearch();
            }}
          />
          <button type="button" className="icon-btn" onClick={handleUserSearch} aria-label="Search user">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
              <path d="M15.5 14h-.79l-.28-.27A6.471 6.471 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z" />
            </svg>
          </button>
        </div>
      </div>

      <div className="chat-list">
        {isSearching ? (
          <div className="no-chats-msg">Searching...</div>
        ) : searchResults.length > 0 ? (
          searchResults.map((u) => (
            <div key={u.firebaseUID} className="chat-item" onClick={() => onSelectUser(u)}>
              <div className="avatar">
                <img
                  src={
                    u.avatar ||
                    `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(u.name || 'User')}`
                  }
                  alt={u.name}
                />
              </div>
              <div className="chat-info">
                <span className="chat-name">{u.name}</span>
                <p className="latest-msg" style={{ color: 'var(--accent)' }}>
                  {u.chatId}
                </p>
              </div>
            </div>
          ))
        ) : searchQuery ? (
          <div className="no-chats-msg">No user found with that Chat ID.</div>
        ) : (
          <div className="no-chats-msg">Enter a Chat ID to find someone.</div>
        )}
      </div>
    </div>
  );
};

export default NewChatDrawer;
