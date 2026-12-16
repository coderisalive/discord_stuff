import React, { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { useScreenShare } from '../../hooks/useScreenShare';

const ScreenShareModal = ({ socket, roomId, currentUid, onInviteChat, onClose }) => {
  const stageRef = useRef(null);
  const mainVideoRef = useRef(null);
  const pipCamRef = useRef(null);
  const autoInvitedRef = useRef(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [isRemoteAudioMuted, setIsRemoteAudioMuted] = useState(false);

  const {
    participants,
    isScreenSharing,
    hasSystemAudio,
    isMicMuted,
    isCameraOn,
    localScreenStream,
    localCamStream,
    remoteStream,
    connectionState,
    quality,
    error,
    startScreenSharing,
    stopScreenSharing,
    toggleMic,
    toggleCamera,
    triggerIceRestart,
    leaveSession,
  } = useScreenShare({ socket, roomId, currentUid });

  const activeStageStream = remoteStream || localScreenStream;

  useEffect(() => {
    const videoEl = mainVideoRef.current;
    if (!videoEl) return;
    videoEl.srcObject = activeStageStream || null;
    if (activeStageStream && typeof videoEl.play === 'function') {
      const playPromise = videoEl.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          // Browsers block unmuted autoplay before user interaction; fall back to muted playback
          videoEl.muted = true;
          setIsRemoteAudioMuted(true);
          const retry = videoEl.play();
          if (retry && typeof retry.catch === 'function') retry.catch(() => {});
          if (remoteStream) {
            toast('Screen video started muted. Click Unmute Audio to hear sound.');
          }
        });
      }
    }
  }, [activeStageStream, remoteStream]);

  useEffect(() => {
    if (pipCamRef.current) {
      pipCamRef.current.srcObject = localCamStream || null;
    }
  }, [localCamStream]);

  const peerIsSharing = participants.some((p) => p.uid !== currentUid && p.screenSharing);

  const handleStartSharing = async () => {
    const started = await startScreenSharing();
    if (started && onInviteChat && !autoInvitedRef.current && participants.length < 2) {
      autoInvitedRef.current = true;
      await onInviteChat({ roomId });
    }
  };

  const handleFullscreen = () => {
    if (!stageRef.current) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      stageRef.current.requestFullscreen?.().catch(() => {});
    }
  };

  const handleLeave = () => {
    leaveSession();
    onClose();
  };

  return (
    <div className={`wp-overlay ${isMinimized ? 'is-minimized' : ''}`}>
      <div
        className={`wp-shell ${isMinimized ? 'is-minimized' : ''}`}
        role="dialog"
        aria-label="Live Screen Sharing"
      >
        <div className="wp-header">
          <div className="wp-header-left">
            <h3 className="wp-title">Live Screen Sharing</h3>
            {!isMinimized && (
              <>
                <span className="wp-code-pill" style={{ cursor: 'default' }}>
                  ICE: {connectionState}
                </span>
                <span
                  className={`wp-sync-pill ${
                    quality.status === 'good'
                      ? 'synced'
                      : quality.status === 'fair'
                        ? 'syncing'
                        : connectionState === 'failed'
                          ? 'disconnected'
                          : 'synced'
                  }`}
                >
                  <span className="wp-sync-dot" />
                  {quality.rttMs !== null ? `${quality.rttMs} ms (${quality.status})` : 'WebRTC P2P'}
                </span>
                {hasSystemAudio && (
                  <span className="wp-badge wp-badge-ready">Screen Audio On</span>
                )}
              </>
            )}
          </div>

          <div className="wp-header-actions">
            {!isMinimized && onInviteChat && (
              <button
                type="button"
                className="wp-btn wp-btn-primary"
                onClick={() => onInviteChat({ roomId })}
              >
                Invite Friend
              </button>
            )}
            {!isMinimized && (
              <button type="button" className="wp-btn wp-btn-secondary" onClick={triggerIceRestart}>
                Reconnect ICE
              </button>
            )}
            <button
              type="button"
              className="wp-btn wp-btn-secondary"
              onClick={() => setIsMinimized((prev) => !prev)}
            >
              {isMinimized ? 'Maximize' : 'Minimize'}
            </button>
            <button type="button" className="wp-btn wp-btn-danger" onClick={handleLeave}>
              Leave
            </button>
          </div>
        </div>

        <div className="wp-body">
          <div className="wp-stage" ref={stageRef}>
            <div className={`wp-video-wrap ${activeStageStream ? '' : 'is-empty'}`}>
              {activeStageStream ? (
                <video
                  ref={mainVideoRef}
                  autoPlay
                  playsInline
                  muted={Boolean(localScreenStream && !remoteStream) || isRemoteAudioMuted}
                  className="wp-video"
                />
              ) : (
                <div className="wp-stage-placeholder">
                  {peerIsSharing ? (
                    <>
                      <h3>Connecting to Shared Screen...</h3>
                      <p>
                        Your friend is sharing their screen. Receiving WebRTC video stream now
                        (ICE: {connectionState}).
                      </p>
                      <p className="wp-hint-text">
                        If the screen stays blank across different mobile/Wi-Fi networks, tap{' '}
                        <strong>Reconnect ICE</strong> above or ensure TURN credentials are
                        configured.
                      </p>
                    </>
                  ) : (
                    <>
                      <h3>Ready to Share Your Screen</h3>
                      <p>
                        Click <strong>Share Screen</strong> below to broadcast your entire screen,
                        an application window, or a browser tab. An invite with a{' '}
                        <strong>View Screen Share</strong> button is automatically posted to chat.
                      </p>
                      <p className="wp-hint-text">
                        Note: Desktop browsers can share screens; mobile browsers can view shared
                        screens and share camera/mic. System audio depends on browser/OS support.
                      </p>
                    </>
                  )}
                  {error && <p className="wp-alert-text">{error}</p>}
                </div>
              )}

              {isCameraOn && localCamStream && (
                <div className="ss-pip-cam">
                  <video ref={pipCamRef} autoPlay playsInline muted />
                </div>
              )}
            </div>

            <div className="ss-dock">
              {isScreenSharing ? (
                <button type="button" className="wp-btn wp-btn-danger" onClick={stopScreenSharing}>
                  Stop Sharing
                </button>
              ) : (
                <button type="button" className="wp-btn wp-btn-primary" onClick={handleStartSharing}>
                  Share Screen
                </button>
              )}

              <button
                type="button"
                className={`wp-btn ${isMicMuted ? 'wp-btn-secondary' : 'wp-btn-success'}`}
                onClick={toggleMic}
              >
                {isMicMuted ? 'Mic Muted' : 'Mic Active'}
              </button>

              <button
                type="button"
                className={`wp-btn ${isCameraOn ? 'wp-btn-success' : 'wp-btn-secondary'}`}
                onClick={toggleCamera}
              >
                {isCameraOn ? 'Camera On' : 'Camera Off'}
              </button>

              {remoteStream && (
                <button
                  type="button"
                  className={`wp-btn ${isRemoteAudioMuted ? 'wp-btn-primary' : 'wp-btn-secondary'}`}
                  onClick={() => setIsRemoteAudioMuted((m) => !m)}
                >
                  {isRemoteAudioMuted ? 'Unmute Audio' : 'Mute Audio'}
                </button>
              )}

              <button type="button" className="wp-btn wp-btn-secondary" onClick={handleFullscreen}>
                Fullscreen
              </button>
            </div>
            {!isMinimized && isScreenSharing && (
              <p className="wp-hint-text" style={{ padding: '6px 14px 10px', margin: 0 }}>
                Sharing live: switch to the window or tab you want to present (or click Minimize to
                use chat). The preview cannot be clicked to remote-control your desktop.
              </p>
            )}
          </div>

          <aside className="wp-sidebar">
            <div className="wp-card">
              <h4>Session Info</h4>
              <p className="wp-hint-text" style={{ margin: 0 }}>
                1:1 WebRTC peer session with STUN/TURN support and automatic ICE restart.
              </p>
            </div>

            <div className="wp-card">
              <h4>Participants ({participants.length})</h4>
              {participants.map((p) => (
                <div key={p.uid} className="wp-participant">
                  <img
                    src={
                      p.avatar ||
                      `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(p.name || p.uid)}`
                    }
                    alt={p.name}
                  />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, display: 'flex', gap: 6, alignItems: 'center' }}>
                      <span>{p.name}</span>
                      {p.isHost && <span className="wp-badge wp-badge-host">Host</span>}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 2 }}>
                      {p.micMuted ? 'Muted' : 'Mic On'} • {p.cameraOn ? 'Cam On' : 'Cam Off'}
                      {p.screenSharing ? ' • Sharing' : ''}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
};

export default ScreenShareModal;
