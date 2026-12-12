import { useState, useRef, useCallback } from 'react';
import { env } from '../config/env';

/**
 * Encapsulates WebRTC media capture, RTCPeerConnection lifecycle, and ICE/SDP signaling.
 */
export const useWebRTC = (socket, currentUid, onRemoteStream) => {
  const [localStream, setLocalStream] = useState(null);
  const pc = useRef(null);
  const localStreamRef = useRef(null);

  const cleanup = useCallback(() => {
    if (pc.current) {
      pc.current.onicecandidate = null;
      pc.current.ontrack = null;
      pc.current.onconnectionstatechange = null;
      pc.current.close();
      pc.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => track.stop());
      localStreamRef.current = null;
      setLocalStream(null);
    }
  }, []);

  const initLocalStream = useCallback(async (isVideo) => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: isVideo ? { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } } : false,
        audio: true,
      });
      localStreamRef.current = stream;
      setLocalStream(stream);
      return stream;
    } catch {
      return null;
    }
  }, []);

  const createPeerConnection = useCallback(
    (targetUid, streamOverride) => {
      const activeStream = streamOverride || localStreamRef.current;
      pc.current = new RTCPeerConnection({ iceServers: env.iceServers });

      if (activeStream) {
        activeStream.getTracks().forEach((track) => {
          pc.current.addTrack(track, activeStream);
        });
      }

      pc.current.ontrack = (event) => {
        if (onRemoteStream && event.streams[0]) {
          onRemoteStream(event.streams[0]);
        }
      };

      pc.current.onicecandidate = (event) => {
        if (event.candidate && socket) {
          socket.emit('ice_candidate', {
            to: targetUid,
            candidate: event.candidate,
            from: currentUid,
          });
        }
      };

      return pc.current;
    },
    [socket, currentUid, onRemoteStream],
  );

  const createOffer = useCallback(
    async (targetUid) => {
      if (!socket) return;
      const conn = createPeerConnection(targetUid, localStreamRef.current);
      const offer = await conn.createOffer();
      await conn.setLocalDescription(offer);
      socket.emit('webrtc_offer', { to: targetUid, offer, from: currentUid });
    },
    [socket, currentUid, createPeerConnection],
  );

  const handleOffer = useCallback(
    async (offer, targetUid) => {
      if (!socket) return;
      const conn = createPeerConnection(targetUid, localStreamRef.current);
      await conn.setRemoteDescription(new RTCSessionDescription(offer));
      const answer = await conn.createAnswer();
      await conn.setLocalDescription(answer);
      socket.emit('webrtc_answer', { to: targetUid, answer, from: currentUid });
    },
    [socket, currentUid, createPeerConnection],
  );

  const handleAnswer = useCallback(async (answer) => {
    if (pc.current) {
      await pc.current.setRemoteDescription(new RTCSessionDescription(answer));
    }
  }, []);

  const handleIceCandidate = useCallback(async (candidate) => {
    if (pc.current && candidate) {
      await pc.current.addIceCandidate(new RTCIceCandidate(candidate));
    }
  }, []);

  return {
    localStream,
    localStreamRef,
    initLocalStream,
    createOffer,
    handleOffer,
    handleAnswer,
    handleIceCandidate,
    cleanup,
  };
};
