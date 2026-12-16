import React, { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { useWatchPartyRoom } from '../../hooks/useWatchPartyRoom';
import { useWatchPartySync } from '../../hooks/useWatchPartySync';
import WatchPartyChatPanel from './WatchPartyChatPanel';

const formatBytes = (bytes) => {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val.toFixed(idx > 1 ? 2 : 0)} ${units[idx]}`;
};

const formatDuration = (sec) => {
  if (!sec || !Number.isFinite(sec)) return '0:00';
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
};

const WatchPartyModal = ({
  socket,
  isConnected,
  currentUid,
  initialRoom,
  chatName,
  chatMessages = [],
  onSendChatMessage,
  onInviteChat,
  onClose,
}) => {
  const videoRef = useRef(null);
  const stageRef = useRef(null);
  const fileInputRef = useRef(null);
  const guestLocalFileRef = useRef(null);

  const {
    roomState,
    roomId,
    movie,
    isHost,
    localVideoUrl,
    localVerified,
    uploadState,
    downloadState,
    clockOffsetMs,
    startUpload,
    pauseUpload,
    resumeUpload,
    cancelUpload,
    startOrResumeDownload,
    pauseDownload,
    saveMovieToDevice,
    verifyLocalDeviceFile,
    toggleReady,
    leaveOrCloseRoom,
  } = useWatchPartyRoom({ socket, isConnected, currentUid, initialRoom });

  const { syncStatus, driftSeconds, hostPlay, hostPause, hostSeek, hostSetRate, hostEnded } =
    useWatchPartySync({
      videoRef,
      socket,
      isConnected,
      roomState,
      isHost,
      clockOffsetMs,
    });

  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [isPlayerMinimized, setIsPlayerMinimized] = useState(false);
  const [chatMode, setChatMode] = useState(() => (onSendChatMessage ? 'docked' : 'minimized'));
  const [seenMsgCount, setSeenMsgCount] = useState(chatMessages.length);

  const unreadChatCount =
    chatMode === 'minimized' ? Math.max(0, chatMessages.length - seenMsgCount) : 0;

  const handleChatModeChange = (nextMode) => {
    if (nextMode === 'minimized') {
      setSeenMsgCount(chatMessages.length);
    } else {
      setSeenMsgCount(chatMessages.length);
    }
    setChatMode(nextMode);
  };

  const room = roomState?.room;
  const participants = roomState?.participants || [];
  const playback = roomState?.playback;
  const me = participants.find((p) => p.userId === currentUid);

  const allReady =
    participants.length > 0 && participants.every((p) => p.verified === true && p.ready === true);
  const canControlPlayback =
    isHost &&
    localVerified &&
    allReady &&
    ['READY', 'PLAYING', 'PAUSED', 'ENDED'].includes(room?.status);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.volume = isMuted ? 0 : volume;
    }
  }, [volume, isMuted]);

  useEffect(() => {
    if (room?.status === 'CLOSED') {
      toast('Watch Party ended by host');
    }
  }, [room?.status]);

  const handleFileSelected = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const allowed = ['video/mp4', 'video/webm', 'video/x-matroska', 'video/quicktime'];
    const extAllowed = /\.(mp4|m4v|webm|mkv|mov)$/i.test(file.name);
    if (!allowed.includes(file.type) && !extAllowed) {
      toast.error('Unsupported format. Please choose MP4, WebM, MKV, or MOV.');
      return;
    }
    startUpload(file);
  };

  const handleFullscreen = () => {
    if (!stageRef.current) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      stageRef.current.requestFullscreen?.().catch(() => {});
    }
  };

  const handleExit = async () => {
    await leaveOrCloseRoom();
    onClose();
  };

  if (!room) return null;

  const syncLabel =
    syncStatus === 'synced'
      ? 'Synced'
      : syncStatus === 'syncing'
        ? `Synchronizing (${driftSeconds > 0 ? '+' : ''}${driftSeconds}s)`
        : 'Connection lost';

  return (
    <div className={`wp-overlay ${isPlayerMinimized ? 'is-minimized' : ''}`}>
      <div
        className={`wp-shell ${isPlayerMinimized ? 'is-minimized' : ''}`}
        role="dialog"
        aria-label="Watch Party"
      >
        <div className="wp-header">
          <div className="wp-header-left">
            <h3 className="wp-title">{room.title}</h3>
            {!isPlayerMinimized && (
              <>
                <button
                  type="button"
                  className="wp-code-pill"
                  title="Copy room code"
                  onClick={() => {
                    navigator.clipboard?.writeText(room.roomCode);
                    toast.success(`Copied room code ${room.roomCode}`);
                  }}
                >
                  {room.roomCode}
                </button>
                <span className="wp-code-pill" style={{ cursor: 'default' }}>
                  {room.status}
                </span>
              </>
            )}
            <span className={`wp-sync-pill ${syncStatus}`}>
              <span className="wp-sync-dot" />
              {syncLabel}
            </span>
          </div>

          <div className="wp-header-actions">
            {!isPlayerMinimized && (
              <button
                type="button"
                className="wp-btn wp-btn-secondary"
                onClick={() =>
                  handleChatModeChange(chatMode === 'minimized' ? 'docked' : 'minimized')
                }
              >
                {chatMode === 'minimized' ? 'Open Chat' : 'Hide Chat'}
                {unreadChatCount > 0 && (
                  <span className="wp-unread-pill">{unreadChatCount}</span>
                )}
              </button>
            )}
            {!isPlayerMinimized && onInviteChat && (
              <button
                type="button"
                className="wp-btn wp-btn-primary"
                onClick={() => onInviteChat({ roomId, roomCode: room.roomCode })}
              >
                Invite Friend
              </button>
            )}
            <button
              type="button"
              className="wp-btn wp-btn-secondary"
              aria-label={isPlayerMinimized ? 'Maximize Watch Party' : 'Minimize Watch Party'}
              onClick={() => setIsPlayerMinimized((prev) => !prev)}
            >
              {isPlayerMinimized ? 'Maximize' : 'Minimize'}
            </button>
            <button type="button" className="wp-btn wp-btn-danger" onClick={handleExit}>
              Exit Room
            </button>
          </div>
        </div>

        <div className={`wp-body ${chatMode === 'maximized' ? 'has-maximized-chat' : ''}`}>
          <div className="wp-stage" ref={stageRef}>
            <div className={`wp-video-wrap ${localVideoUrl ? '' : 'is-empty'}`}>
              {localVideoUrl ? (
                <video
                  ref={videoRef}
                  src={localVideoUrl}
                  className="wp-video"
                  onTimeUpdate={() => setCurrentTime(videoRef.current?.currentTime || 0)}
                  onLoadedMetadata={() => setDuration(videoRef.current?.duration || movie?.duration || 0)}
                  onEnded={() => {
                    if (isHost) hostEnded();
                  }}
                />
              ) : (
                <div className="wp-stage-placeholder">
                  {isHost && !movie && (
                    <>
                      <h3>Select a Local Movie to Watch Together</h3>
                      <p>
                        Your friend will download and verify the exact same file locally via
                        SHA-256 so playback stays frame-accurate without streaming raw video over
                        chat.
                      </p>
                      <input
                        ref={fileInputRef}
                        type="file"
                        hidden
                        accept=".mp4,.m4v,.webm,.mkv,.mov,video/mp4,video/webm,video/x-matroska,video/quicktime"
                        onChange={handleFileSelected}
                      />
                      {uploadState.status === 'idle' || uploadState.status === 'error' ? (
                        <button
                          type="button"
                          className="wp-btn wp-btn-primary"
                          onClick={() => fileInputRef.current?.click()}
                        >
                          Choose Movie File
                        </button>
                      ) : (
                        <div>
                          <div className="wp-progress-track">
                            <div
                              className="wp-progress-fill"
                              style={{ width: `${uploadState.progress}%` }}
                            />
                          </div>
                          <p>
                            Uploading: {uploadState.progress}% ({formatBytes(uploadState.bytesPerSecond)}/s)
                          </p>
                          <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
                            {uploadState.status === 'uploading' ? (
                              <button type="button" className="wp-btn wp-btn-secondary" onClick={pauseUpload}>
                                Pause
                              </button>
                            ) : (
                              <button type="button" className="wp-btn wp-btn-primary" onClick={resumeUpload}>
                                Resume
                              </button>
                            )}
                            <button type="button" className="wp-btn wp-btn-danger" onClick={cancelUpload}>
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}
                      {uploadState.error && (
                        <p className="wp-alert-text">{uploadState.error}</p>
                      )}
                    </>
                  )}

                  {!isHost && !movie && (
                    <>
                      <h3>Waiting for Host to Upload Movie...</h3>
                      <p>Once the host finishes uploading, you can download and verify the movie.</p>
                    </>
                  )}

                  {!isHost && movie && (
                    <>
                      <h3>{movie.originalFileName}</h3>
                      <p>
                        Size: {formatBytes(movie.fileSize)}
                        {movie.resolution ? ` • ${movie.resolution}` : ''}
                        {movie.videoCodec ? ` • ${movie.videoCodec.toUpperCase()}` : ''}
                      </p>
                      {(downloadState.status === 'downloading' ||
                        downloadState.status === 'paused' ||
                        downloadState.status === 'verifying') && (
                        <div>
                          <div className="wp-progress-track">
                            <div
                              className="wp-progress-fill"
                              style={{ width: `${downloadState.progress}%` }}
                            />
                          </div>
                          <p>
                            {downloadState.status === 'verifying'
                              ? 'Verifying SHA-256 integrity...'
                              : `${downloadState.progress}% (${formatBytes(
                                  downloadState.downloadedBytes,
                                )} / ${formatBytes(movie.fileSize)}) • ${formatBytes(
                                  downloadState.bytesPerSecond,
                                )}/s${
                                  downloadState.etaSeconds
                                    ? ` • ${formatDuration(downloadState.etaSeconds)} left`
                                    : ''
                                }`}
                          </p>
                        </div>
                      )}
                      <input
                        ref={guestLocalFileRef}
                        type="file"
                        hidden
                        accept=".mp4,.m4v,.webm,.mkv,.mov,video/mp4,video/webm,video/x-matroska,video/quicktime"
                        onChange={(e) => {
                          const selected = e.target.files?.[0];
                          e.target.value = '';
                          if (selected) verifyLocalDeviceFile(selected);
                        }}
                      />
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'center', marginTop: 12 }}>
                        {downloadState.status === 'downloading' ? (
                          <button type="button" className="wp-btn wp-btn-secondary" onClick={pauseDownload}>
                            Pause Download
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              className="wp-btn wp-btn-primary"
                              onClick={startOrResumeDownload}
                            >
                              {downloadState.status === 'paused'
                                ? 'Resume Download'
                                : downloadState.status === 'error'
                                  ? 'Retry Download'
                                  : 'Download & Verify Movie'}
                            </button>
                            <button
                              type="button"
                              className="wp-btn wp-btn-secondary"
                              onClick={() => guestLocalFileRef.current?.click()}
                            >
                              Open Local File
                            </button>
                          </>
                        )}
                      </div>
                      <p className="wp-hint-text" style={{ marginTop: 8 }}>
                        Downloads save to your phone or laptop Downloads folder and cache locally for
                        instant playback. Already have the movie? Pick it with Open Local File.
                      </p>
                      {downloadState.error && (
                        <p className="wp-alert-text">{downloadState.error}</p>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>

            <div className="wp-controls-bar">
              <input
                type="range"
                className="wp-timeline"
                min={0}
                max={duration || movie?.duration || 100}
                step={0.5}
                value={currentTime}
                disabled={!canControlPlayback}
                onChange={(e) => hostSeek(Number(e.target.value))}
                aria-label="Movie timeline"
              />
              <div className="wp-controls-row">
                <div className="wp-controls-group">
                  {playback?.isPlaying ? (
                    <button
                      type="button"
                      className="wp-btn wp-btn-secondary"
                      disabled={!canControlPlayback}
                      onClick={hostPause}
                    >
                      Pause
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="wp-btn wp-btn-primary"
                      disabled={!canControlPlayback}
                      onClick={hostPlay}
                    >
                      Play
                    </button>
                  )}
                  <span className="wp-mono" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    {formatDuration(currentTime)} / {formatDuration(duration || movie?.duration)}
                  </span>
                </div>

                <div className="wp-controls-group">
                  <button
                    type="button"
                    className="wp-btn wp-btn-secondary"
                    aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
                    onClick={() => setIsMuted((m) => !m)}
                  >
                    {isMuted ? 'Muted' : 'Sound'}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={isMuted ? 0 : volume}
                    onChange={(e) => {
                      setIsMuted(false);
                      setVolume(Number(e.target.value));
                    }}
                    style={{ width: 80 }}
                    aria-label="Volume"
                  />
                  {isHost && (
                    <select
                      value={playback?.playbackRate || 1}
                      disabled={!canControlPlayback}
                      onChange={(e) => hostSetRate(Number(e.target.value))}
                      style={{
                        background: 'var(--elevated)',
                        color: 'var(--text-main)',
                        border: '1px solid var(--border)',
                        borderRadius: 6,
                        padding: '4px 8px',
                      }}
                      aria-label="Playback speed"
                    >
                      {[0.5, 0.75, 1, 1.25, 1.5, 2].map((r) => (
                        <option key={r} value={r}>
                          {r}x
                        </option>
                      ))}
                    </select>
                  )}
                  <button type="button" className="wp-btn wp-btn-secondary" onClick={handleFullscreen}>
                    Fullscreen
                  </button>
                </div>
              </div>
            </div>
          </div>

          <aside className="wp-sidebar">
            <WatchPartyChatPanel
              chatName={chatName}
              messages={chatMessages}
              currentUid={currentUid}
              chatMode={chatMode}
              unreadCount={unreadChatCount}
              onChangeMode={handleChatModeChange}
              onSendMessage={onSendChatMessage}
            />

            <div className="wp-card">
              <h4>Ready Together</h4>
              <p className="wp-hint-text" style={{ margin: '0 0 10px 0' }}>
                {allReady
                  ? 'Both people are verified and ready. Host controls playback.'
                  : 'Playback starts once every participant downloads, verifies SHA-256, and clicks Ready.'}
              </p>
              <button
                type="button"
                className={`wp-btn ${me?.ready ? 'wp-btn-success' : 'wp-btn-primary'}`}
                style={{ width: '100%' }}
                disabled={!localVerified}
                onClick={toggleReady}
              >
                {me?.ready ? 'Ready (Click to Unready)' : 'Ready Together'}
              </button>
            </div>

            {movie && (
              <div className="wp-card">
                <h4>Movie Details</h4>
                <div style={{ fontSize: 12, color: 'var(--text-main)', lineHeight: 1.6 }}>
                  <div>
                    <strong>File:</strong> {movie.originalFileName}
                  </div>
                  <div>
                    <strong>Size:</strong> {formatBytes(movie.fileSize)}
                  </div>
                  {movie.resolution && (
                    <div>
                      <strong>Resolution:</strong> {movie.resolution}
                    </div>
                  )}
                  {movie.videoCodec && (
                    <div>
                      <strong>Codec:</strong> {movie.videoCodec}
                      {movie.audioCodec ? ` / ${movie.audioCodec}` : ''}
                    </div>
                  )}
                  {movie.duration && (
                    <div>
                      <strong>Duration:</strong> {formatDuration(movie.duration)}
                    </div>
                  )}
                  <div className="wp-mono" style={{ wordBreak: 'break-all', color: 'var(--text-secondary)', marginTop: 4 }}>
                    <strong>SHA-256:</strong> {movie.sha256?.slice(0, 16)}...
                  </div>
                  {localVideoUrl && !isHost && (
                    <button
                      type="button"
                      className="wp-btn wp-btn-secondary"
                      style={{ width: '100%', marginTop: 10 }}
                      onClick={saveMovieToDevice}
                    >
                      Save Copy to Device
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="wp-card">
              <h4>Participants ({participants.length})</h4>
              {participants.map((p) => (
                <div key={p.userId} className="wp-participant">
                  <img
                    src={
                      p.avatar ||
                      `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(p.name || p.userId)}`
                    }
                    alt={p.name}
                  />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, display: 'flex', gap: 6, alignItems: 'center' }}>
                      <span>{p.name}</span>
                      {p.isHost && <span className="wp-badge wp-badge-host">Host</span>}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 2 }}>
                      {p.verified
                        ? 'SHA-256 Verified'
                        : p.downloadStatus === 'downloading'
                          ? `Downloading ${p.downloadProgress}%`
                          : p.downloadStatus || 'Waiting'}
                    </div>
                  </div>
                  <span className={`wp-badge ${p.ready ? 'wp-badge-ready' : 'wp-badge-wait'}`}>
                    {p.ready ? 'Ready' : 'Wait'}
                  </span>
                </div>
              ))}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
};

export default WatchPartyModal;
