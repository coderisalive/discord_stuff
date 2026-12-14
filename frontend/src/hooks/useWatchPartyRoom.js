import { useState, useEffect, useCallback, useRef } from 'react';
import toast from 'react-hot-toast';
import { watchPartyApi } from '../services/watchPartyApi';
import { movieLocalStore } from '../services/movieLocalStore';
import { uploadMovieInChunks, downloadMovieWithResume } from '../services/movieTransfer';
import { computeBlobSha256 } from '../utils/sha256Stream';

/**
 * Coordinates Watch Party room lifecycle, chunked upload/resume,
 * streaming OPFS/IDB download with SHA-256 verification, and Ready Together state.
 */
export const useWatchPartyRoom = ({ socket, isConnected, currentUid, initialRoom = null }) => {
  const [roomState, setRoomState] = useState(initialRoom);
  const [localVideoUrl, setLocalVideoUrl] = useState(null);
  const [localVerified, setLocalVerified] = useState(false);

  const [uploadState, setUploadState] = useState({
    status: 'idle',
    uploadId: null,
    progress: 0,
    bytesPerSecond: 0,
    error: null,
  });

  const [downloadState, setDownloadState] = useState({
    status: 'idle',
    progress: 0,
    downloadedBytes: 0,
    totalBytes: 0,
    bytesPerSecond: 0,
    etaSeconds: null,
    error: null,
  });

  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const uploadAbortRef = useRef(null);
  const downloadAbortRef = useRef(null);
  const selectedFileRef = useRef(null);
  const videoUrlRef = useRef(null);
  const lastProgressSentRef = useRef(0);

  const roomId = roomState?.room?.roomId || null;
  const movie = roomState?.movie || null;
  const isHost = Boolean(roomState?.room?.hostId && roomState.room.hostId === currentUid);

  const setPlayableObjectUrl = useCallback((fileOrBlob) => {
    if (videoUrlRef.current) {
      URL.revokeObjectURL(videoUrlRef.current);
      videoUrlRef.current = null;
    }
    if (fileOrBlob) {
      const nextUrl = URL.createObjectURL(fileOrBlob);
      videoUrlRef.current = nextUrl;
      setLocalVideoUrl(nextUrl);
    } else {
      setLocalVideoUrl(null);
    }
  }, []);

  useEffect(() => {
    return () => {
      uploadAbortRef.current?.abort();
      downloadAbortRef.current?.abort();
      if (videoUrlRef.current) {
        URL.revokeObjectURL(videoUrlRef.current);
        videoUrlRef.current = null;
      }
    };
  }, []);

  // Join socket room, receive authoritative snapshots, and measure clock offset
  useEffect(() => {
    if (!socket || !roomId) return undefined;

    socket.emit('movie:sync:request', { roomId });
    socket.emit('movie:ping', { clientSentAt: Date.now() });

    const onState = (snapshot) => {
      if (snapshot?.room?.roomId !== roomId) return;
      setRoomState(snapshot);
    };

    const onPong = ({ clientSentAt, serverTime }) => {
      const now = Date.now();
      const rtt = Math.max(0, now - clientSentAt);
      setClockOffsetMs(serverTime + rtt / 2 - now);
    };

    const onError = (err) => {
      toast.error(err?.message || 'Watch Party error');
    };

    socket.on('movie:state', onState);
    socket.on('movie:pong', onPong);
    socket.on('movie:error', onError);

    const pingTimer = setInterval(() => {
      socket.emit('movie:ping', { clientSentAt: Date.now() });
    }, 15000);

    return () => {
      clearInterval(pingTimer);
      socket.off('movie:state', onState);
      socket.off('movie:pong', onPong);
      socket.off('movie:error', onError);
    };
  }, [socket, roomId]);

  // Resync on reconnect
  useEffect(() => {
    if (socket && isConnected && roomId) {
      socket.emit('movie:sync:request', { roomId });
    }
  }, [socket, isConnected, roomId]);

  // Check if movie already exists locally in OPFS/IDB when movie metadata arrives
  useEffect(() => {
    if (!movie?.movieId || isHost) return undefined;
    let active = true;

    movieLocalStore
      .getVerifiedBlob(movie.movieId)
      .then(async (blob) => {
        if (!active || !blob || blob.size !== movie.fileSize) return;
        const hash = await computeBlobSha256(blob);
        if (!active || hash !== movie.sha256) return;
        setPlayableObjectUrl(blob);
        setLocalVerified(true);
        setDownloadState({
          status: 'verified',
          progress: 100,
          downloadedBytes: movie.fileSize,
          totalBytes: movie.fileSize,
          bytesPerSecond: 0,
          etaSeconds: 0,
          error: null,
        });
        socket?.emit('movie:ready', { roomId, verified: true, ready: false });
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [movie?.movieId, movie?.fileSize, movie?.sha256, isHost, roomId, socket, setPlayableObjectUrl]);

  const startUpload = useCallback(
    async (file, resumeUploadId = null) => {
      if (!roomId || !file) return;
      selectedFileRef.current = file;
      const controller = new AbortController();
      uploadAbortRef.current = controller;

      setUploadState({
        status: 'uploading',
        uploadId: resumeUploadId,
        progress: 0,
        bytesPerSecond: 0,
        error: null,
      });

      try {
        const result = await uploadMovieInChunks({
          roomId,
          file,
          existingUploadId: resumeUploadId,
          signal: controller.signal,
          onProgress: (p) => {
            setUploadState({
              status: p.progress === 100 ? 'complete' : 'uploading',
              uploadId: p.uploadId,
              progress: p.progress,
              bytesPerSecond: p.bytesPerSecond,
              error: null,
            });
          },
        });

        setPlayableObjectUrl(file);
        setLocalVerified(true);
        if (result?.roomState) {
          setRoomState(result.roomState);
        }
        socket?.emit('movie:upload:complete', {
          roomId,
          movieId: result.movie.movieId,
        });
        toast.success('Movie uploaded & verified!');
      } catch (err) {
        if (err?.name === 'AbortError') {
          setUploadState((prev) => ({ ...prev, status: 'paused' }));
        } else {
          setUploadState((prev) => ({
            ...prev,
            status: 'error',
            error: err?.message || 'Upload failed',
          }));
          toast.error(err?.message || 'Movie upload failed');
        }
      }
    },
    [roomId, socket, setPlayableObjectUrl],
  );

  const pauseUpload = useCallback(() => {
    uploadAbortRef.current?.abort();
  }, []);

  const resumeUpload = useCallback(() => {
    if (selectedFileRef.current && uploadState.uploadId) {
      startUpload(selectedFileRef.current, uploadState.uploadId);
    }
  }, [startUpload, uploadState.uploadId]);

  const cancelUpload = useCallback(async () => {
    uploadAbortRef.current?.abort();
    if (uploadState.uploadId) {
      await watchPartyApi.cancelUpload(uploadState.uploadId).catch(() => {});
    }
    setUploadState({ status: 'idle', uploadId: null, progress: 0, bytesPerSecond: 0, error: null });
  }, [uploadState.uploadId]);

  const startOrResumeDownload = useCallback(async () => {
    if (!roomId || !movie) return;
    const controller = new AbortController();
    downloadAbortRef.current = controller;

    setDownloadState((prev) => ({ ...prev, status: 'downloading', error: null }));

    try {
      const blob = await downloadMovieWithResume({
        roomId,
        movie,
        signal: controller.signal,
        onProgress: (p) => {
          setDownloadState({ ...p, error: null });
          const now = Date.now();
          if (now - lastProgressSentRef.current > 700 || p.status === 'verified') {
            lastProgressSentRef.current = now;
            socket?.emit('movie:download:progress', {
              roomId,
              status: p.status,
              progress: p.progress,
              bytesPerSecond: p.bytesPerSecond || 0,
            });
          }
        },
      });

      setPlayableObjectUrl(blob);
      setLocalVerified(true);
      socket?.emit('movie:ready', { roomId, verified: true, ready: false });
      toast.success('Movie downloaded & SHA-256 verified!');
    } catch (err) {
      if (err?.name === 'AbortError') {
        setDownloadState((prev) => ({ ...prev, status: 'paused' }));
        socket?.emit('movie:download:progress', {
          roomId,
          status: 'paused',
          progress: downloadState.progress,
        });
      } else {
        setDownloadState((prev) => ({
          ...prev,
          status: 'error',
          error: err?.message || 'Download failed',
        }));
        socket?.emit('movie:download:progress', {
          roomId,
          status: 'error',
          progress: 0,
        });
        toast.error(err?.message || 'Movie download failed');
      }
    }
  }, [roomId, movie, socket, downloadState.progress, setPlayableObjectUrl]);

  const pauseDownload = useCallback(() => {
    downloadAbortRef.current?.abort();
  }, []);

  const toggleReady = useCallback(() => {
    if (!socket || !roomId || !localVerified) return;
    const me = roomState?.participants?.find((p) => p.userId === currentUid);
    const nextReady = !me?.ready;
    socket.emit('movie:ready', { roomId, verified: true, ready: nextReady });
  }, [socket, roomId, localVerified, roomState?.participants, currentUid]);

  const leaveOrCloseRoom = useCallback(async () => {
    uploadAbortRef.current?.abort();
    downloadAbortRef.current?.abort();
    if (socket && roomId) {
      socket.emit('movie:room:leave', { roomId });
    }
    if (movie?.movieId && !isHost) {
      await movieLocalStore.deleteMovie(movie.movieId).catch(() => {});
    }
    setPlayableObjectUrl(null);
  }, [socket, roomId, movie?.movieId, isHost, setPlayableObjectUrl]);

  return {
    roomState,
    setRoomState,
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
    toggleReady,
    leaveOrCloseRoom,
  };
};
