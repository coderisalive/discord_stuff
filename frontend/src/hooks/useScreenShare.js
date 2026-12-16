import { useState, useEffect, useRef, useCallback } from 'react';
import toast from 'react-hot-toast';
import { env } from '../config/env';

const serializeSessionDescription = (desc) =>
  desc ? { type: desc.type, sdp: desc.sdp } : desc;

const serializeIceCandidate = (cand) =>
  cand && typeof cand.toJSON === 'function' ? cand.toJSON() : cand;

/**
 * Manages Discord-style 1:1 WebRTC live screen sharing (screen/window/tab + system/tab audio
 * + microphone + webcam), RTCDataChannel control messages, ICE restart, and stats quality.
 */
export const useScreenShare = ({ socket, roomId, currentUid }) => {
  const [participants, setParticipants] = useState([]);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [hasSystemAudio, setHasSystemAudio] = useState(false);
  const [isMicMuted, setIsMicMuted] = useState(true);
  const [isCameraOn, setIsCameraOn] = useState(false);
  const [localScreenStream, setLocalScreenStream] = useState(null);
  const [localCamStream, setLocalCamStream] = useState(null);
  const [remoteStream, setRemoteStream] = useState(null);
  const [connectionState, setConnectionState] = useState('idle');
  const [quality, setQuality] = useState({ status: 'unknown', rttMs: null });
  const [error, setError] = useState(null);

  const pcRef = useRef(null);
  const dataChannelRef = useRef(null);
  const screenStreamRef = useRef(null);
  const micStreamRef = useRef(null);
  const camStreamRef = useRef(null);
  const remotePeerUidRef = useRef(null);
  const offeredPeerRef = useRef(null);
  const pendingCandidatesRef = useRef([]);

  const getRemotePeerUid = useCallback(
    (list) => {
      const peer = (list || participants).find((p) => p.uid !== currentUid);
      if (peer?.uid) remotePeerUidRef.current = peer.uid;
      return remotePeerUidRef.current;
    },
    [participants, currentUid],
  );

  const attachTracksSafely = useCallback((pc, stream) => {
    if (!pc || !stream) return;
    const existingSenders = typeof pc.getSenders === 'function' ? pc.getSenders() : [];
    stream.getTracks().forEach((track) => {
      if (!existingSenders.some((sender) => sender.track === track)) {
        pc.addTrack(track, stream);
      }
    });
  }, []);

  const flushPendingCandidates = useCallback(async (pc) => {
    if (!pc || !pc.remoteDescription || pendingCandidatesRef.current.length === 0) return;
    const queued = [...pendingCandidatesRef.current];
    pendingCandidatesRef.current = [];
    for (const candidate of queued) {
      await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
    }
  }, []);

  const cleanupPeer = useCallback(() => {
    pendingCandidatesRef.current = [];
    offeredPeerRef.current = null;
    if (dataChannelRef.current) {
      dataChannelRef.current.close();
      dataChannelRef.current = null;
    }
    if (pcRef.current) {
      pcRef.current.onicecandidate = null;
      pcRef.current.ontrack = null;
      pcRef.current.onconnectionstatechange = null;
      pcRef.current.ondatachannel = null;
      pcRef.current.close();
      pcRef.current = null;
    }
    setRemoteStream(null);
    setConnectionState('idle');
  }, []);

  const stopAllLocalMedia = useCallback(() => {
    [screenStreamRef, micStreamRef, camStreamRef].forEach((ref) => {
      if (ref.current) {
        ref.current.getTracks().forEach((t) => t.stop());
        ref.current = null;
      }
    });
    setLocalScreenStream(null);
    setLocalCamStream(null);
    setIsScreenSharing(false);
    setHasSystemAudio(false);
    setIsCameraOn(false);
    setIsMicMuted(true);
  }, []);

  const ensurePeerConnection = useCallback(
    (targetUid) => {
      if (targetUid) remotePeerUidRef.current = targetUid;
      if (pcRef.current) {
        [screenStreamRef.current, micStreamRef.current, camStreamRef.current]
          .filter(Boolean)
          .forEach((s) => attachTracksSafely(pcRef.current, s));
        return pcRef.current;
      }

      const pc = new RTCPeerConnection({ iceServers: env.iceServers });
      pcRef.current = pc;

      const channel = pc.createDataChannel('control', { ordered: true });
      dataChannelRef.current = channel;

      pc.ondatachannel = (ev) => {
        dataChannelRef.current = ev.channel;
      };

      const inboundStream = typeof MediaStream !== 'undefined' ? new MediaStream() : null;
      pc.ontrack = (ev) => {
        const stream = ev.streams?.[0];
        if (stream) {
          setRemoteStream(
            typeof MediaStream !== 'undefined' ? new MediaStream(stream.getTracks()) : stream,
          );
        } else if (ev.track && inboundStream) {
          inboundStream.addTrack(ev.track);
          setRemoteStream(new MediaStream(inboundStream.getTracks()));
        }
      };

      pc.onicecandidate = (ev) => {
        const peerUid = remotePeerUidRef.current;
        if (ev.candidate && socket && roomId && peerUid) {
          socket.emit('screen:ice-candidate', {
            roomId,
            to: peerUid,
            candidate: serializeIceCandidate(ev.candidate),
          });
        }
      };

      pc.onconnectionstatechange = async () => {
        const st = pc.connectionState;
        setConnectionState(st);
        if (st === 'failed' && remotePeerUidRef.current && socket && roomId) {
          try {
            const offer = await pc.createOffer({ iceRestart: true });
            await pc.setLocalDescription(offer);
            socket.emit('screen:offer', {
              roomId,
              to: remotePeerUidRef.current,
              offer: serializeSessionDescription(offer),
              iceRestart: true,
            });
          } catch {
            setError('WebRTC connection failed. Try reconnecting.');
          }
        }
      };

      // Attach any already-captured local tracks once without duplicate senders
      [screenStreamRef.current, micStreamRef.current, camStreamRef.current]
        .filter(Boolean)
        .forEach((s) => attachTracksSafely(pc, s));

      return pc;
    },
    [socket, roomId, attachTracksSafely],
  );

  const sendOfferToPeer = useCallback(
    async (peerUid, { iceRestart = false } = {}) => {
      if (!socket || !roomId || !peerUid) return;
      const pc = ensurePeerConnection(peerUid);
      const offer = await pc.createOffer(iceRestart ? { iceRestart: true } : undefined);
      await pc.setLocalDescription(offer);
      offeredPeerRef.current = peerUid;
      socket.emit('screen:offer', {
        roomId,
        to: peerUid,
        offer: serializeSessionDescription(offer),
        iceRestart,
      });
    },
    [socket, roomId, ensurePeerConnection],
  );

  // Join & subscribe to screen:* events
  useEffect(() => {
    if (!socket || !roomId) return undefined;

    socket.emit('screen:join', { roomId });

    const onRoomState = (state) => {
      if (state.roomId !== roomId) return;
      setParticipants(state.participants || []);
      const peer = (state.participants || []).find((p) => p.uid !== currentUid);
      if (peer) {
        remotePeerUidRef.current = peer.uid;
        const hasActiveLocal = Boolean(
          screenStreamRef.current || micStreamRef.current || camStreamRef.current,
        );
        // Send an offer even if pcRef was created before the second participant joined
        if (hasActiveLocal && offeredPeerRef.current !== peer.uid) {
          void sendOfferToPeer(peer.uid, { iceRestart: Boolean(pcRef.current) });
        }
      }
    };

    const onOffer = async ({ from, offer }) => {
      try {
        const pc = ensurePeerConnection(from);
        await pc.setRemoteDescription(new RTCSessionDescription(offer));
        await flushPendingCandidates(pc);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        offeredPeerRef.current = from;
        socket.emit('screen:answer', {
          roomId,
          to: from,
          answer: serializeSessionDescription(answer),
        });
      } catch (err) {
        setError(err?.message || 'Failed to accept screen share offer');
      }
    };

    const onAnswer = async ({ answer }) => {
      if (!pcRef.current) return;
      try {
        await pcRef.current.setRemoteDescription(new RTCSessionDescription(answer));
        await flushPendingCandidates(pcRef.current);
      } catch (err) {
        setError(err?.message || 'Failed to finalize screen share connection');
      }
    };

    const onIceCandidate = async ({ candidate }) => {
      if (!candidate) return;
      if (pcRef.current && pcRef.current.remoteDescription) {
        await pcRef.current.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
      } else {
        pendingCandidatesRef.current.push(candidate);
      }
    };

    const onStop = () => {
      setRemoteStream(null);
      toast('Screen sharing stopped', { icon: '🖥️' });
    };

    const onParticipantLeft = () => {
      remotePeerUidRef.current = null;
      cleanupPeer();
    };

    const onError = (err) => {
      setError(err?.message || 'Screen sharing error');
    };

    socket.on('screen:room-state', onRoomState);
    socket.on('screen:offer', onOffer);
    socket.on('screen:answer', onAnswer);
    socket.on('screen:ice-candidate', onIceCandidate);
    socket.on('screen:stop', onStop);
    socket.on('screen:participant-left', onParticipantLeft);
    socket.on('screen:error', onError);

    return () => {
      socket.off('screen:room-state', onRoomState);
      socket.off('screen:offer', onOffer);
      socket.off('screen:answer', onAnswer);
      socket.off('screen:ice-candidate', onIceCandidate);
      socket.off('screen:stop', onStop);
      socket.off('screen:participant-left', onParticipantLeft);
      socket.off('screen:error', onError);
    };
  }, [
    socket,
    roomId,
    currentUid,
    ensurePeerConnection,
    cleanupPeer,
    sendOfferToPeer,
    flushPendingCandidates,
  ]);

  // Monitor WebRTC connection quality via getStats()
  useEffect(() => {
    if (connectionState !== 'connected') return undefined;

    const timer = setInterval(async () => {
      if (!pcRef.current) return;
      try {
        const stats = await pcRef.current.getStats();
        let rttMs = null;
        stats.forEach((report) => {
          if (report.type === 'candidate-pair' && report.state === 'succeeded' && report.currentRoundTripTime) {
            rttMs = Math.round(report.currentRoundTripTime * 1000);
          }
        });
        const status =
          rttMs === null ? 'good' : rttMs < 80 ? 'good' : rttMs < 200 ? 'fair' : 'poor';
        setQuality({ status, rttMs });
      } catch {
        // Ignore transient stats errors
      }
    }, 3000);

    return () => clearInterval(timer);
  }, [connectionState]);

  const stopScreenSharing = useCallback(() => {
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((track) => {
        if (pcRef.current) {
          const sender = pcRef.current.getSenders().find((s) => s.track === track);
          if (sender) pcRef.current.removeTrack(sender);
        }
        track.stop();
      });
      screenStreamRef.current = null;
    }
    setLocalScreenStream(null);
    setIsScreenSharing(false);
    setHasSystemAudio(false);
    if (socket && roomId) {
      socket.emit('screen:stop', { roomId });
    }
  }, [socket, roomId]);

  const startScreenSharing = useCallback(async () => {
    setError(null);
      if (!navigator.mediaDevices?.getDisplayMedia) {
        const msg = 'Screen sharing is not supported in this browser.';
        setError(msg);
        toast.error(msg);
        return false;
      }

    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 30, max: 60 } },
        audio: true,
      });

      screenStreamRef.current = stream;
      setLocalScreenStream(stream);
      setIsScreenSharing(true);

      const audioTracks = stream.getAudioTracks();
      const sysAudio = audioTracks.length > 0;
      setHasSystemAudio(sysAudio);

      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.onended = () => {
          stopScreenSharing();
        };
      }

      const peerUid = getRemotePeerUid();
      ensurePeerConnection(peerUid);

      socket?.emit('screen:participant-update', {
        roomId,
        screenSharing: true,
        hasSystemAudio: sysAudio,
      });

      if (peerUid) {
        await sendOfferToPeer(peerUid);
      }
      return true;
    } catch (err) {
      const denied = err?.name === 'NotAllowedError';
      const msg = denied
        ? 'Screen sharing permission was denied.'
        : err?.message || 'Could not start screen sharing';
      setError(msg);
      toast.error(msg);
      return false;
    }
  }, [getRemotePeerUid, ensurePeerConnection, sendOfferToPeer, socket, roomId, stopScreenSharing]);

  const toggleMic = useCallback(async () => {
    try {
      if (!micStreamRef.current) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        micStreamRef.current = stream;
        const peerUid = getRemotePeerUid();
        if (pcRef.current || peerUid) {
          ensurePeerConnection(peerUid);
          if (peerUid) await sendOfferToPeer(peerUid);
        }
        setIsMicMuted(false);
        socket?.emit('screen:participant-update', { roomId, micMuted: false });
        return;
      }

      const track = micStreamRef.current.getAudioTracks()[0];
      if (track) {
        track.enabled = !track.enabled;
        const muted = !track.enabled;
        setIsMicMuted(muted);
        socket?.emit('screen:participant-update', { roomId, micMuted: muted });
      }
    } catch {
      toast.error('Microphone permission denied');
    }
  }, [getRemotePeerUid, ensurePeerConnection, sendOfferToPeer, socket, roomId]);

  const toggleCamera = useCallback(async () => {
    try {
      if (!camStreamRef.current) {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true });
        camStreamRef.current = stream;
        setLocalCamStream(stream);
        setIsCameraOn(true);
        const peerUid = getRemotePeerUid();
        if (pcRef.current || peerUid) {
          ensurePeerConnection(peerUid);
          if (peerUid) await sendOfferToPeer(peerUid);
        }
        socket?.emit('screen:participant-update', { roomId, cameraOn: true });
        return;
      }

      camStreamRef.current.getTracks().forEach((t) => {
        if (pcRef.current) {
          const sender = pcRef.current.getSenders().find((s) => s.track === t);
          if (sender) pcRef.current.removeTrack(sender);
        }
        t.stop();
      });
      camStreamRef.current = null;
      setLocalCamStream(null);
      setIsCameraOn(false);
      socket?.emit('screen:participant-update', { roomId, cameraOn: false });
      const peerUid = getRemotePeerUid();
      if (peerUid && pcRef.current) await sendOfferToPeer(peerUid);
    } catch {
      toast.error('Camera permission denied');
    }
  }, [getRemotePeerUid, ensurePeerConnection, sendOfferToPeer, socket, roomId]);

  const triggerIceRestart = useCallback(async () => {
    const peerUid = getRemotePeerUid();
    if (peerUid && pcRef.current) {
      await sendOfferToPeer(peerUid, { iceRestart: true });
      toast('Re-negotiating WebRTC connection...', { icon: '🔄' });
    }
  }, [getRemotePeerUid, sendOfferToPeer]);

  const leaveSession = useCallback(() => {
    stopAllLocalMedia();
    cleanupPeer();
    remotePeerUidRef.current = null;
    if (socket && roomId) {
      socket.emit('screen:leave', { roomId });
    }
  }, [stopAllLocalMedia, cleanupPeer, socket, roomId]);

  useEffect(() => {
    return () => {
      stopAllLocalMedia();
      cleanupPeer();
    };
  }, [stopAllLocalMedia, cleanupPeer]);

  return {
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
  };
};
