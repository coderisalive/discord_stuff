import React, { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { useAuth } from '../context/AuthContext';
import { useChatsList } from '../hooks/useChatsList';
import CreateGroupModal from './CreateGroupModal';
import ProfileDrawer from './sidebar/ProfileDrawer';
import NewChatDrawer from './sidebar/NewChatDrawer';
import PrivacySettingsPanel from './sidebar/PrivacySettingsPanel';
import MessageRequestsDrawer from './sidebar/MessageRequestsDrawer';
import ThemeToggle from './ThemeToggle';

const Sidebar = ({ onChatSelect, selectedChatId }) => {
  const {
    user,
    socket,
    onlineUsers,
    logout,
    updateProfile,
    uploadProfilePicture,
    searchUsers,
    getContacts,
    removeContact,
    getGroups,
    changePassword,
    resetUnread,
    checkChatIdAvailability,
    changeChatId,
    getPrivacySettings,
    updatePrivacySettings,
    listBlockedUsers,
    blockUser,
    unblockUser,
    startDirectConversation,
    listMessageRequests,
    sendMessageRequest,
    respondMessageRequest,
  } = useAuth();

  const { allChats, setAllChats, refreshChats } = useChatsList({ user, socket, getContacts, getGroups });

  const [activeFilter, setActiveFilter] = useState('All');
  const [searchTerm, setSearchTerm] = useState('');
  const [activeDrawer, setActiveDrawer] = useState('chats'); // chats | profile | newChat | privacy | requests
  const [pendingRequestCount, setPendingRequestCount] = useState(0);
  const [showCreateGroup, setShowCreateGroup] = useState(false);
  const [profileModalChat, setProfileModalChat] = useState(null);

  const loadPendingRequests = useCallback(async () => {
    try {
      const pending = await listMessageRequests({ direction: 'incoming', status: 'pending' });
      setPendingRequestCount(Array.isArray(pending) ? pending.length : 0);
    } catch {
      // Ignore transient error
    }
  }, [listMessageRequests]);

  useEffect(() => {
    if (!user?.uid) return undefined;
    const t = setTimeout(() => {
      void loadPendingRequests();
    }, 0);

    const onReqReceived = (payload) => {
      setPendingRequestCount((c) => c + 1);
      toast(`New message request from ${payload?.peer?.name || 'someone'}`);
    };
    const onReqUpdated = (payload) => {
      void loadPendingRequests();
      if (payload?.status === 'accepted') {
        toast.success(`${payload?.peer?.name || 'User'} accepted your message request`);
        void refreshChats();
      }
    };

    if (socket) {
      socket.on('message_request_received', onReqReceived);
      socket.on('message_request_updated', onReqUpdated);
    }
    return () => {
      clearTimeout(t);
      if (socket) {
        socket.off('message_request_received', onReqReceived);
        socket.off('message_request_updated', onReqUpdated);
      }
    };
  }, [user?.uid, socket, loadPendingRequests, refreshChats]);

  const filteredChats = (allChats || []).filter((chat) => {
    if (!chat) return false;
    const nameStr = chat.name || chat.id || 'Unknown';
    const chatIdStr = chat.chatId || '';
    const matchesSearch =
      nameStr.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (!chat.isGroup && chatIdStr.toLowerCase().includes(searchTerm.toLowerCase()));

    if (activeFilter === 'Unread') return matchesSearch && chat.unread > 0;
    if (activeFilter === 'Favourites') return matchesSearch && chat.favourite;
    return matchesSearch;
  });

  const handleStartDirectChat = async (candidate) => {
    const res = await startDirectConversation({ chatId: candidate.chatId });
    const contact = res?.contact;
    if (!contact?.uid) return;

    const existingChat = allChats.find((c) => (c.uid || c.id) === contact.uid);
    const chatEntry = existingChat || {
      ...contact,
      id: contact.uid,
      lastMessage: 'Say hello',
      lastMessageTime: Date.now(),
      unread: 0,
      favourite: false,
    };

    if (!existingChat) {
      setAllChats((prev) => [chatEntry, ...prev]);
    }
    onChatSelect(chatEntry);
    setActiveDrawer('chats');
  };

  const handleRemoveContact = async (e, chatUid) => {
    e.stopPropagation();
    if (window.confirm('Remove this contact?')) {
      await removeContact(chatUid);
    }
  };

  if (activeDrawer === 'profile') {
    return (
      <ProfileDrawer
        user={user}
        socket={socket}
        onClose={() => setActiveDrawer('chats')}
        onLogout={logout}
        onUpdateProfile={updateProfile}
        onUploadAvatar={uploadProfilePicture}
        onChangePassword={changePassword}
        onCheckChatIdAvailability={checkChatIdAvailability}
        onChangeChatId={changeChatId}
        onOpenPrivacy={() => setActiveDrawer('privacy')}
      />
    );
  }

  if (activeDrawer === 'privacy') {
    return (
      <PrivacySettingsPanel
        user={user}
        getPrivacySettings={getPrivacySettings}
        updatePrivacySettings={updatePrivacySettings}
        checkChatIdAvailability={checkChatIdAvailability}
        changeChatId={changeChatId}
        listBlockedUsers={listBlockedUsers}
        unblockUser={unblockUser}
        onOpenRequests={() => setActiveDrawer('requests')}
        onClose={() => setActiveDrawer('chats')}
      />
    );
  }

  if (activeDrawer === 'requests') {
    return (
      <MessageRequestsDrawer
        listMessageRequests={listMessageRequests}
        respondMessageRequest={respondMessageRequest}
        blockUser={blockUser}
        listBlockedUsers={listBlockedUsers}
        unblockUser={unblockUser}
        onAcceptedChat={() => {
          void loadPendingRequests();
          void refreshChats();
        }}
        onClose={() => {
          void loadPendingRequests();
          setActiveDrawer('chats');
        }}
      />
    );
  }

  if (activeDrawer === 'newChat') {
    return (
      <NewChatDrawer
        searchUsers={searchUsers}
        onStartDirectChat={handleStartDirectChat}
        onSendMessageRequest={sendMessageRequest}
        onClose={() => setActiveDrawer('chats')}
      />
    );
  }

  return (
    <div className="sidebar">
      <div className="sidebar-header">
        <div className="header-top">
          <h1>Chats</h1>
          <div className="header-actions">
            <button type="button" className="icon-btn" title="Profile" aria-label="Profile" onClick={() => setActiveDrawer('profile')}>
              <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
                <path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z" />
              </svg>
            </button>
            <button type="button" className="icon-btn" title="Privacy & Discovery" aria-label="Privacy & Discovery" onClick={() => setActiveDrawer('privacy')}>
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
              </svg>
            </button>
            <button
              type="button"
              className="icon-btn"
              style={{ position: 'relative' }}
              title="Message Requests"
              aria-label="Message Requests"
              onClick={() => setActiveDrawer('requests')}
            >
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" />
                <polyline points="22,6 12,13 2,6" />
              </svg>
              {pendingRequestCount > 0 && (
                <span className="icon-badge-dot">{pendingRequestCount}</span>
              )}
            </button>
            <button type="button" className="icon-btn" title="New Group" aria-label="New Group" onClick={() => setShowCreateGroup(true)}>
              <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
                <path d="M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5s-3 1.34-3 3 1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 2.02 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z" />
              </svg>
            </button>
            <button type="button" className="icon-btn" title="Find People" aria-label="Find People" onClick={() => setActiveDrawer('newChat')}>
              <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
                <path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z" />
              </svg>
            </button>
            <ThemeToggle compact />
          </div>
        </div>

        <div className="search-container">
          <div className="search-bar">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
              <path d="M15.5 14h-.79l-.28-.27A6.471 6.471 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z" />
            </svg>
            <input
              type="text"
              placeholder="Search or start a new chat"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
        </div>

        <div className="filter-chips">
          {['All', 'Unread', 'Favourites'].map((filter) => (
            <button
              type="button"
              key={filter}
              className={`chip ${activeFilter === filter ? 'active' : ''}`}
              onClick={() => setActiveFilter(filter)}
            >
              {filter}
            </button>
          ))}
        </div>
      </div>

      <div className="chat-list">
        {filteredChats.map((chat) => {
          const chatUid = chat.uid || chat.id;
          const isOnline = !chat.isGroup && Boolean(onlineUsers?.has?.(chatUid));
          return (
            <div
              key={chat.id}
              className={`chat-item ${selectedChatId === chat.id ? 'active' : ''}`}
              onClick={() => {
                onChatSelect(chat);
                if (chat.unread > 0 && !chat.isGroup) {
                  resetUnread(chatUid);
                }
              }}
            >
              <div
                className="avatar"
                onClick={(e) => {
                  e.stopPropagation();
                  setProfileModalChat(chat);
                }}
                style={{ cursor: 'pointer', position: 'relative' }}
                title="View Profile"
              >
                <img src={chat.avatar} alt={chat.name} />
                {isOnline && (
                  <span
                    style={{
                      position: 'absolute',
                      bottom: 2,
                      right: 2,
                      width: 10,
                      height: 10,
                      borderRadius: '50%',
                      background: 'var(--status-ok)',
                      border: '2px solid var(--bg)',
                    }}
                    title="Online"
                  />
                )}
              </div>
              <div className="chat-info">
                <div className="chat-info-top">
                  <span className="chat-name">{chat.name}</span>
                  <span className="chat-time">
                    {chat.lastMessageTime
                      ? new Date(chat.lastMessageTime).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })
                      : 'just now'}
                  </span>
                </div>
                <div className="chat-info-bottom">
                  <p className="latest-msg">{chat.lastMessage || 'Say hello'}</p>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', pointerEvents: 'auto' }}>
                    {chat.unread > 0 && <span className="unread-badge">{chat.unread}</span>}
                    {!chat.isGroup && (
                      <button
                        type="button"
                        className="remove-btn"
                        title="Remove Contact"
                        onClick={(e) => handleRemoveContact(e, chatUid)}
                      >
                        <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
                          <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
                        </svg>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
        {filteredChats.length === 0 && <div className="no-chats-msg">No chats found.</div>}
      </div>

      <div className="sidebar-footer">
        <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true">
          <path d="M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zM9 6c0-1.66 1.34-3 3-3s3 1.34 3 3v2H9V6zm9 14H6V10h12v10zm-6-3c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2z" />
        </svg>
        <span>Your personal messages are end-to-end encrypted</span>
      </div>

      {showCreateGroup && (
        <CreateGroupModal
          onClose={() => setShowCreateGroup(false)}
          onSuccess={(group) => {
            onChatSelect(group);
            setShowCreateGroup(false);
          }}
        />
      )}

      {profileModalChat && (
        <div className="modal-overlay" onClick={() => setProfileModalChat(null)}>
          <div
            className="modal-content"
            style={{ maxWidth: '350px', textAlign: 'center', padding: '30px', position: 'relative' }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="icon-btn"
              onClick={() => setProfileModalChat(null)}
              style={{ position: 'absolute', top: '15px', right: '15px' }}
            >
              <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor">
                <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
              </svg>
            </button>
            <img
              src={profileModalChat.avatar}
              alt={profileModalChat.name}
              style={{
                width: '120px',
                height: '120px',
                borderRadius: '50%',
                marginBottom: '16px',
                border: '3px solid var(--accent)',
              }}
            />
            <h2 style={{ marginBottom: '8px', wordBreak: 'break-word' }}>{profileModalChat.name}</h2>
            {profileModalChat.chatId && (
              <p className="mono-text" style={{ color: 'var(--accent)', marginBottom: '8px', fontSize: '14px', wordBreak: 'break-word' }}>
                {profileModalChat.chatId}
              </p>
            )}
            {profileModalChat.isGroup && (
              <p style={{ color: 'var(--text-secondary)', marginBottom: '8px', fontSize: '14px' }}>
                Group Chat
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default Sidebar;
