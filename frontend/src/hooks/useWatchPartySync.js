import { useState, useEffect, useCallback, useRef } from 'react';

const SMALL_DRIFT_THRESHOLD_SEC = 0.15;
const HARD_SEEK_THRESHOLD_SEC = 0.6;

/**
 * Synchronizes an HTML5 <video> element with authoritative server Watch Party state,
 * implementing clock-offset estimation, soft playbackRate nudging, hard-seek drift correction,
 * and feedback-loop prevention.
 */
export const useWatchPartySync = ({
  videoRef,
  socket,
  isConnected,
  roomState,
  isHost,
  clockOffsetMs,
}) => {
  const [syncStatus, setSyncStatus] = useState('synced'); // 'synced' | 'syncing' | 'disconnected'
  const [driftSeconds, setDriftSeconds] = useState(0);

  const isRemoteSyncRef = useRef(false);
  const lastAppliedSeqRef = useRef(-1);
  const roomStateRef = useRef(roomState);
  const clockOffsetRef = useRef(clockOffsetMs);

  useEffect(() => {
    roomStateRef.current = roomState;
  }, [roomState]);

  useEffect(() => {
    clockOffsetRef.current = clockOffsetMs;
  }, [clockOffsetMs]);

  const roomId = roomState?.room?.roomId || null;
  const playback = roomState?.playback || null;

  const estimateExpectedPosition = useCallback((pb) => {
    if (!pb) return 0;
    if (!pb.isPlaying) return Number(pb.currentPosition) || 0;
    const serverNow = Date.now() + clockOffsetRef.current;
    const elapsedSec = Math.max(0, (serverNow - pb.lastStateUpdateAt) / 1000);
    return Math.max(0, (Number(pb.currentPosition) || 0) + elapsedSec * (pb.playbackRate || 1));
  }, []);

  const applyAuthoritativeState = useCallback(
    async (pb) => {
      const video = videoRef.current;
      if (!video || !pb) return;

      if (typeof pb.sequenceNumber === 'number' && pb.sequenceNumber < lastAppliedSeqRef.current) {
        return;
      }
      lastAppliedSeqRef.current = pb.sequenceNumber ?? lastAppliedSeqRef.current;

      const targetPos = estimateExpectedPosition(pb);
      isRemoteSyncRef.current = true;
      try {
        if (Math.abs((video.currentTime || 0) - targetPos) > SMALL_DRIFT_THRESHOLD_SEC) {
          video.currentTime = targetPos;
        }
        video.playbackRate = pb.playbackRate || 1;

        if (pb.isPlaying && video.paused) {
          await video.play().catch(() => {});
        } else if (!pb.isPlaying && !video.paused) {
          video.pause();
        }
        setSyncStatus('synced');
        setDriftSeconds(0);
      } finally {
        setTimeout(() => {
          isRemoteSyncRef.current = false;
        }, 120);
      }
    },
    [videoRef, estimateExpectedPosition],
  );

  // Apply authoritative state updates
  useEffect(() => {
    if (!isConnected) {
      setSyncStatus('disconnected');
      return;
    }
    if (playback) {
      void applyAuthoritativeState(playback);
    }
  }, [isConnected, playback, applyAuthoritativeState]);

  // Handle periodic 2s drift correction heartbeats
  useEffect(() => {
    if (!socket || !roomId) return undefined;

    const onSyncHeartbeat = (syncPayload) => {
      if (syncPayload.roomId !== roomId) return;
      const video = videoRef.current;
      if (!video) return;

      const serverNow = Date.now() + clockOffsetRef.current;
      const networkElapsed = Math.max(0, (serverNow - syncPayload.serverTime) / 1000);
      const targetPos = syncPayload.isPlaying
        ? syncPayload.expectedPosition + networkElapsed * (syncPayload.playbackRate || 1)
        : syncPayload.expectedPosition;

      const drift = (video.currentTime || 0) - targetPos;
      const absDrift = Math.abs(drift);
      setDriftSeconds(Number(drift.toFixed(2)));

      if (absDrift <= SMALL_DRIFT_THRESHOLD_SEC) {
        if (video.playbackRate !== (syncPayload.playbackRate || 1)) {
          video.playbackRate = syncPayload.playbackRate || 1;
        }
        setSyncStatus('synced');
        return;
      }

      isRemoteSyncRef.current = true;
      setSyncStatus('syncing');

      if (absDrift <= HARD_SEEK_THRESHOLD_SEC && syncPayload.isPlaying) {
        // Gentle playback rate nudge to converge without jarring seek
        const baseRate = syncPayload.playbackRate || 1;
        video.playbackRate = drift > 0 ? Math.max(0.5, baseRate - 0.08) : Math.min(2, baseRate + 0.08);
      } else {
        video.currentTime = targetPos;
        video.playbackRate = syncPayload.playbackRate || 1;
      }

      setTimeout(() => {
        isRemoteSyncRef.current = false;
        setSyncStatus('synced');
      }, 250);
    };

    socket.on('movie:sync', onSyncHeartbeat);
    return () => {
      socket.off('movie:sync', onSyncHeartbeat);
    };
  }, [socket, roomId, videoRef]);

  const emitPlayback = useCallback(
    (eventName, extra = {}) => {
      if (!socket || !roomId || !isHost || isRemoteSyncRef.current) return;
      const eventId =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `evt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      socket.emit(eventName, { roomId, eventId, ...extra });
    },
    [socket, roomId, isHost],
  );

  const hostPlay = useCallback(() => {
    const pos = videoRef.current?.currentTime || 0;
    emitPlayback('movie:play', { position: pos });
  }, [emitPlayback, videoRef]);

  const hostPause = useCallback(() => {
    const pos = videoRef.current?.currentTime || 0;
    emitPlayback('movie:pause', { position: pos });
  }, [emitPlayback, videoRef]);

  const hostSeek = useCallback(
    (position) => {
      if (videoRef.current) {
        isRemoteSyncRef.current = true;
        videoRef.current.currentTime = position;
        setTimeout(() => {
          isRemoteSyncRef.current = false;
        }, 80);
      }
      emitPlayback('movie:seek', { position });
    },
    [emitPlayback, videoRef],
  );

  const hostSetRate = useCallback(
    (playbackRate) => {
      const pos = videoRef.current?.currentTime || 0;
      emitPlayback('movie:rate', { playbackRate, position: pos });
    },
    [emitPlayback, videoRef],
  );

  const hostEnded = useCallback(() => {
    emitPlayback('movie:ended');
  }, [emitPlayback]);

  return {
    syncStatus: isConnected ? syncStatus : 'disconnected',
    driftSeconds,
    hostPlay,
    hostPause,
    hostSeek,
    hostSetRate,
    hostEnded,
  };
};
