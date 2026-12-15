import React, { useRef, useState, lazy, Suspense } from 'react';
import data from '@emoji-mart/data';
import StickerPicker from '../StickerPicker';
import toast from 'react-hot-toast';

const EmojiPicker = lazy(() => import('@emoji-mart/react'));

const formatTimer = (seconds) => {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
};

const MessageInput = ({
  isGroup,
  isUploading,
  isRecording,
  recordingTime,
  onSendText,
  onSendGif,
  onUploadImage,
  onStartRecording,
  onStopRecording,
  onCancelRecording,
  onStartGame,
}) => {
  const [msg, setMsg] = useState('');
  const [sendViewOnce, setSendViewOnce] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showStickerPicker, setShowStickerPicker] = useState(false);
  const [showGameMenu, setShowGameMenu] = useState(false);
  const fileInputRef = useRef(null);

  const handleSend = async () => {
    if (!msg.trim()) return;
    const sent = await onSendText({ text: msg, isViewOnce: sendViewOnce });
    if (sent) {
      setMsg('');
      setSendViewOnce(false);
      setShowEmojiPicker(false);
      setShowStickerPicker(false);
    }
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      toast.error('File is too large. Max 5MB allowed.');
      return;
    }
    await onUploadImage(file, sendViewOnce);
    setSendViewOnce(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  return (
    <div className="input-area">
      <input
        type="file"
        ref={fileInputRef}
        hidden
        accept="image/jpeg,image/png,image/webp,image/gif"
        onChange={handleFileChange}
      />
      <button
        type="button"
        className="icon-btn"
        onClick={() => fileInputRef.current?.click()}
        disabled={isUploading}
        title="Attach image"
      >
        {isUploading ? (
          <div
            className="upload-spinner"
            style={{
              width: '20px',
              height: '20px',
              border: '2px solid var(--accent)',
              borderTopColor: 'transparent',
              borderRadius: '50%',
              animation: 'spin 1s linear infinite',
            }}
          />
        ) : (
          <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor">
            <path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z" />
          </svg>
        )}
      </button>

      <div className="sticker-picker-container">
        <button
          type="button"
          className={`icon-btn ${showStickerPicker ? 'active' : ''}`}
          onClick={() => {
            setShowStickerPicker((p) => !p);
            setShowEmojiPicker(false);
          }}
          title="GIFs"
        >
          <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor">
            <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8zm-5-9h10v2H7z" />
          </svg>
        </button>
        {showStickerPicker && (
          <StickerPicker
            onSelectGif={(gifUrl) => onSendGif(gifUrl)}
            onClose={() => setShowStickerPicker(false)}
          />
        )}
      </div>

      <div style={{ position: 'relative' }}>
        <button
          type="button"
          className={`icon-btn ${showEmojiPicker ? 'active' : ''}`}
          onClick={() => {
            setShowEmojiPicker((p) => !p);
            setShowStickerPicker(false);
          }}
          title="Emoji"
        >
          <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor">
            <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8zm3.5-9c.83 0 1.5-.67 1.5-1.5S16.33 8 15.5 8 14 8.67 14 9.5s.67 1.5 1.5 1.5zm-7 0c.83 0 1.5-.67 1.5-1.5S9.33 8 8.5 8 7 8.67 7 9.5 7.67 11 8.5 11zm3.5 6.5c2.33 0 4.31-1.46 5.11-3.5H6.89c.8 2.04 2.78 3.53 5.11 3.53z" />
          </svg>
        </button>
        {showEmojiPicker && (
          <div style={{ position: 'absolute', bottom: '60px', left: '-20px', zIndex: 1001 }}>
            <Suspense fallback={<div style={{ padding: '12px' }}>Loading emojis...</div>}>
              <EmojiPicker
                data={data}
                onEmojiSelect={(emoji) => setMsg((prev) => prev + emoji.native)}
                theme="dark"
              />
            </Suspense>
          </div>
        )}
      </div>

      {!isGroup && (
        <div style={{ position: 'relative' }}>
          <button
            type="button"
            className={`icon-btn ${showGameMenu ? 'active' : ''}`}
            onClick={() => setShowGameMenu((p) => !p)}
            title="Play a Game"
          >
            <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor">
              <path d="M21 6H3c-1.1 0-2 .9-2 2v8c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2zm-10 7H8v3H6v-3H3v-2h3V8h2v3h3v2zm4.5 2c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5zm4-3c-.83 0-1.5-.67-1.5-1.5S18.67 9 19.5 9s1.5.67 1.5 1.5-.67 1.5-1.5 1.5z" />
            </svg>
          </button>
          {showGameMenu && (
            <div className="game-select-menu">
              <button
                type="button"
                onClick={() => {
                  onStartGame('tictactoe');
                  setShowGameMenu(false);
                }}
              >
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M9 3v18M15 3v18M3 9h18M3 15h18" />
                </svg>
                Tic-Tac-Toe
              </button>
              <button
                type="button"
                onClick={() => {
                  onStartGame('numberguess');
                  setShowGameMenu(false);
                }}
              >
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M4 9h16M4 15h16M10 3L8 21M16 3l-2 18" />
                </svg>
                Number Guess
              </button>
            </div>
          )}
        </div>
      )}

      <button
        type="button"
        className={`icon-btn view-once-toggle ${sendViewOnce ? 'active' : ''}`}
        onClick={() => setSendViewOnce((p) => !p)}
        title="Send as View Once"
      >
        <div className="view-once-badge">1</div>
      </button>

      <div className="msg-input-wrapper">
        {isRecording ? (
          <div className="recording-indicator">
            <div className="pulse-dot" />
            <span>Recording {formatTimer(recordingTime)}</span>
          </div>
        ) : (
          <input
            type="text"
            placeholder="Type a message"
            value={msg}
            onChange={(e) => setMsg(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSend();
            }}
          />
        )}
      </div>

      {isRecording ? (
        <div className="rec-actions" style={{ display: 'flex', gap: '8px' }}>
          <button type="button" className="icon-btn cancel-btn" onClick={onCancelRecording} title="Cancel">
            <svg viewBox="0 0 24 24" width="24" height="24" fill="#ff6b6b">
              <path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z" />
            </svg>
          </button>
          <button type="button" className="icon-btn stop-btn" onClick={onStopRecording} title="Send voice note">
            <svg viewBox="0 0 24 24" width="24" height="24" fill="var(--accent)">
              <path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z" />
            </svg>
          </button>
        </div>
      ) : msg ? (
        <button type="button" className="icon-btn send-btn" onClick={handleSend} title="Send">
          <svg viewBox="0 0 24 24" width="24" height="24" fill="var(--accent)">
            <path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z" />
          </svg>
        </button>
      ) : (
        <button type="button" className="icon-btn mic-btn" onClick={onStartRecording} title="Record voice note">
          <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor">
            <path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3z" />
            <path d="M17 11c0 2.76-2.24 5-5 5s-5-2.24-5-5H5c0 3.53 2.61 6.43 6 6.92V21h2v-3.08c3.39-.49 6-3.39 6-6.92h-2z" />
          </svg>
        </button>
      )}
    </div>
  );
};

export default MessageInput;
