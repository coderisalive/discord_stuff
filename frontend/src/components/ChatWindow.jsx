import React, { useState, useRef, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { useCalling } from '../calling/CallingContext';
import { useChatMessages } from '../hooks/useChatMessages';
import { useVoiceRecorder } from '../hooks/useVoiceRecorder';
import { useViewOnceBurn } from '../hooks/useViewOnceBurn';
import ChatHeader from './chat/ChatHeader';
import MessageBubble from './chat/MessageBubble';
import MessageInput from './chat/MessageInput';
import ViewOnceModal from './chat/ViewOnceModal';
import GameOverlayModal from './chat/GameOverlayModal';
import GroupInfoModal from './GroupInfoModal';
import AddMemberModal from './AddMemberModal';
import ChatInfoModal from './ChatInfoModal';

const ChatWindow = ({ chat, onBack }) => {
  const {
    user,
    getChatId,
    socket,
    onlineUsers,
    getSharedKeyForUser,
    getGroupKey,
  } = useAuth();
  const { startCall } = useCalling();

  const isGroup = Boolean(chat?.isGroup);
  const currentUid = user?.firebaseUID || user?.uid;
  const targetUid = chat?.firebaseUID || chat?.uid || chat?.id;
  const isOnline = !isGroup && Boolean(onlineUsers?.has?.(targetUid));

  const {
    messages,
    loading,
    loadingOlder,
    hasOlder,
    isUploading,
    activeChatId,
    sendMessage,
    uploadAndSendMedia,
    deleteMsg,
    clearHistory,
    loadOlderMessages,
    markMessageOpened,
  } = useChatMessages({
    chat,
    user,
    socket,
    getChatId,
    getSharedKeyForUser,
    getGroupKey,
  });

  const { isRecording, recordingTime, startRecording, stopRecording, cancelRecording } =
    useVoiceRecorder({
      onRecorded: (audioBlob) => uploadAndSendMedia(audioBlob, { isAudio: true }),
    });

  useViewOnceBurn({ socket, chatId: activeChatId, isGroup, currentUid, messages });

  const [viewingPhoto, setViewingPhoto] = useState(null);
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeMsgId, setActiveMsgId] = useState(null);
  const [activeGameId, setActiveGameId] = useState(null);
  const [activeGameType, setActiveGameType] = useState(null);
  const [showGroupInfo, setShowGroupInfo] = useState(false);
  const [showChatInfo, setShowChatInfo] = useState(false);
  const [showAddMember, setShowAddMember] = useState(false);

  const msgDropdownRef = useRef(null);
  const messagesEndRef = useRef(null);

  useEffect(() => {
    const onOutside = (e) => {
      if (msgDropdownRef.current && !msgDropdownRef.current.contains(e.target)) {
        setActiveMsgId(null);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleStartGame = (gameType = 'tictactoe') => {
    if (!socket || isGroup) return;
    socket.emit('create_game', {
      targetUid,
      senderName: user?.name,
      gameType,
    });
  };

  const handleJoinGame = (gameId, gameType) => {
    if (!socket) return;
    let resolvedType = gameType;
    if (!resolvedType) {
      const invite = messages.find((m) => m.gameId === gameId);
      if (invite?.gameType) resolvedType = invite.gameType;
      else if (invite?.text?.includes('Tic-Tac-Toe')) resolvedType = 'tictactoe';
      else if (invite?.text?.includes('Number Guess')) resolvedType = 'numberguess';
    }
    setActiveGameId(gameId);
    setActiveGameType(resolvedType || 'tictactoe');
    socket.emit('join_game', { gameId });
  };

  const handleClearChat = async () => {
    if (window.confirm('Are you sure you want to clear this chat? This only clears it for you.')) {
      await clearHistory();
    }
  };

  const displayedMessages = messages.filter(
    (m) => !searchQuery.trim() || m.text?.toLowerCase().includes(searchQuery.toLowerCase()),
  );

  return (
    <div className="chat-window">
      <ChatHeader
        chat={chat}
        isGroup={isGroup}
        isOnline={isOnline}
        showSearch={showSearch}
        onToggleSearch={() => setShowSearch((p) => !p)}
        onBack={onBack}
        onStartVoiceCall={() => startCall(chat, false)}
        onStartVideoCall={() => startCall(chat, true)}
        onOpenGroupInfo={() => setShowGroupInfo(true)}
        onOpenChatInfo={() => setShowChatInfo(true)}
        onOpenAddMember={() => setShowAddMember(true)}
        onClearChat={handleClearChat}
      />

      {showSearch && (
        <div style={{ padding: '10px 20px', background: 'var(--search-bg)', borderBottom: '1px solid var(--border)' }}>
          <input
            type="text"
            placeholder="Search messages..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{ width: '100%', padding: '10px 14px', borderRadius: '6px', background: 'var(--bg)', color: 'white', border: '1px solid var(--border)' }}
            autoFocus
          />
        </div>
      )}

      <div className="message-area">
        {loading ? (
          <div className="loading-container">
            <span className="loading-text">Loading messages...</span>
          </div>
        ) : (
          <div className="message-list">
            {hasOlder && (
              <div style={{ textAlign: 'center', margin: '8px 0' }}>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={loadingOlder}
                  onClick={loadOlderMessages}
                  style={{ padding: '6px 14px', borderRadius: '16px', cursor: 'pointer' }}
                >
                  {loadingOlder ? 'Loading...' : 'Load older messages'}
                </button>
              </div>
            )}

            {displayedMessages.map((m) => (
              <MessageBubble
                key={m.id}
                message={m}
                isMine={m.senderId === currentUid}
                isGroup={isGroup}
                isMenuOpen={activeMsgId === m.id}
                menuRef={msgDropdownRef}
                socket={socket}
                currentUid={currentUid}
                onToggleMenu={(id) => setActiveMsgId((prev) => (prev === id ? null : id))}
                onDeleteForMe={async (id) => {
                  await deleteMsg(id, 'local');
                  setActiveMsgId(null);
                }}
                onDeleteForEveryone={async (id) => {
                  await deleteMsg(id, 'global');
                  setActiveMsgId(null);
                }}
                onOpenViewOnce={(msgItem) =>
                  setViewingPhoto({ url: msgItem.imageUrl, id: msgItem.id })
                }
                onJoinGame={handleJoinGame}
              />
            ))}

            {messages.length === 0 && (
              <div className="empty-chat-msg">No messages here yet. Say hi! 👋</div>
            )}
            <div ref={messagesEndRef} />
          </div>
        )}
      </div>

      <MessageInput
        isGroup={isGroup}
        isUploading={isUploading}
        isRecording={isRecording}
        recordingTime={recordingTime}
        onSendText={sendMessage}
        onSendGif={(gifUrl) => sendMessage({ gifUrl })}
        onUploadImage={(file, isViewOnce) => uploadAndSendMedia(file, { isViewOnce })}
        onStartRecording={startRecording}
        onStopRecording={stopRecording}
        onCancelRecording={cancelRecording}
        onStartGame={handleStartGame}
      />

      {showGroupInfo && <GroupInfoModal group={chat} onClose={() => setShowGroupInfo(false)} />}
      {showChatInfo && <ChatInfoModal chat={chat} onClose={() => setShowChatInfo(false)} />}
      {showAddMember && (
        <AddMemberModal
          group={chat}
          onClose={() => setShowAddMember(false)}
          onSuccess={() => setShowAddMember(false)}
        />
      )}

      <GameOverlayModal
        gameId={activeGameId}
        gameType={activeGameType}
        socket={socket}
        currentUserId={currentUid}
        onClose={() => {
          setActiveGameId(null);
          setActiveGameType(null);
        }}
      />

      <ViewOnceModal
        viewingPhoto={viewingPhoto}
        onClose={() => {
          if (viewingPhoto) markMessageOpened(viewingPhoto.id);
          setViewingPhoto(null);
        }}
      />
    </div>
  );
};

export default ChatWindow;
