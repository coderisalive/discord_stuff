import React, { useEffect, useRef } from 'react';
import { useScreenShare } from '../../hooks/useScreenShare';

const ScreenShareModal = ({ socket, roomId, currentUid, onInviteChat, onClose }) => {
  const stageRef = useRef(null);
  const mainVideoRef = useRef(null);
  const pipCamRef = useRef(null);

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
    if (mainVideoRef.current) {
      mainVideoRef.current.srcObject = activeStageStream || null;
    }
  }, [activeStageStream]);

  useEffect(() => {
    if (pipCamRef.current) {
      pipCamRef.current.srcObject = localCamStream || null;
    }
  }, [localCamStream]);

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
    <div className="wp-overlay">
      <div className="wp-shell" role="dialog" aria-label="Live Screen Sharing">
        <div className="wp-header">
          <div className="wp-header-left">
            <h3 className="wp-title">🖥️ Live Screen Sharing</h3>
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
          </div>

          <div className="wp-header-actions">
            {onInviteChat && (
              <button
                type="button"
                className="wp-btn wp-btn-primary"
                onClick={() => onInviteChat({ roomId })}
              >
                Invite Friend
              </button>
            )}
            <button type="button" className="wp-btn wp-btn-secondary" onClick={triggerIceRestart}>
              Reconnect ICE
            </button>
            <button type="button" className="wp-btn wp-btn-danger" onClick={handleLeave}>
              Leave
            </button>
          </div>
        </div>

        <div className="wp-body">
          <div className="wp-stage" ref={stageRef}>
            <div className="wp-video-wrap">
              {activeStageStream ? (
                <video
                  ref={mainVideoRef}
                  autoPlay
                  playsInline
                  muted={Boolean(localScreenStream && !remoteStream)}
                  className="wp-video"
                />
              ) : (
                <div className="wp-stage-placeholder">
                  <h3>Ready to Share Your Screen</h3>
                  <p>
                    Click <strong>Share Screen</strong> below to broadcast your entire screen, an
                    application window, or a browser tab.
                  </p>
                  <p style={{ fontSize: 12, color: '#949ba4' }}>
                    Note: System/tab audio sharing depends on your OS and browser (Chromium on
                    Windows/ChromeOS supports full system &amp; tab audio; macOS/Firefox may only
                    capture tab or mic audio).
                  </p>
                  {error && <p style={{ color: '#f23f43', marginTop: 10 }}>{error}</p>}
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
                  ⏹ Stop Sharing
                </button>
              ) : (
                <button type="button" className="wp-btn wp-btn-primary" onClick={startScreenSharing}>
                  🖥️ Share Screen
                </button>
              )}

              <button
                type="button"
                className={`wp-btn ${isMicMuted ? 'wp-btn-secondary' : 'wp-btn-success'}`}
                onClick={toggleMic}
              >
                {isMicMuted ? '🔇 Mic Muted' : '🎤 Mic Active'}
              </button>

              <button
                type="button"
                className={`wp-btn ${isCameraOn ? 'wp-btn-success' : 'wp-btn-secondary'}`}
                onClick={toggleCamera}
              >
                {isCameraOn ? '📹 Camera On' : '📷 Camera Off'}
              </button>

              <button type="button" className="wp-btn wp-btn-secondary" onClick={handleFullscreen}>
                ⛶ Fullscreen
              </button>
            </div>
          </div>

          <aside className="wp-sidebar">
            <div className="wp-card">
              <h4>Session Info</h4>
              <p style={{ fontSize: 12, color: '#b5bac1', margin: 0 }}>
                Native 1:1 WebRTC peer session with STUN/TURN support and automatic ICE restart.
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
                    <div style={{ fontSize: 11, color: '#949ba4', marginTop: 2 }}>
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
