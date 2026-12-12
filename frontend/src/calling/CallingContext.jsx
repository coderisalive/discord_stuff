import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { useWebRTC } from './useWebRTC';
import toast from 'react-hot-toast';

const CallingContext = createContext(null);

export const useCalling = () => useContext(CallingContext);

/**
 * Manages global WebRTC voice/video call state and Socket.IO signaling.
 */
export const CallingProvider = ({ children }) => {
  const { socket, user } = useAuth();
  const currentUid = user?.firebaseUID || user?.uid || null;

  const [callStatus, setCallStatus] = useState('idle');
  const [isVideo, setIsVideo] = useState(false);
  const [remoteUser, setRemoteUser] = useState(null);
  const [remoteStream, setRemoteStream] = useState(null);
  const [isMuted, setIsMuted] = useState(false);
  const [isCameraOff, setIsCameraOff] = useState(false);

  const callStatusRef = useRef(callStatus);
  const currentCallRef = useRef(null);

  useEffect(() => {
    callStatusRef.current = callStatus;
  }, [callStatus]);

  const onRemoteStream = useCallback((stream) => {
    setRemoteStream(stream);
  }, []);

  const webrtc = useWebRTC(socket, currentUid, onRemoteStream);

  const resetLocalCallState = useCallback(() => {
    setCallStatus('idle');
    setRemoteUser(null);
    setRemoteStream(null);
    setIsMuted(false);
    setIsCameraOff(false);
    webrtc.cleanup();
    currentCallRef.current = null;
  }, [webrtc]);

  const endCall = useCallback(() => {
    if (currentCallRef.current && socket) {
      socket.emit('end_call', { to: currentCallRef.current, from: currentUid });
    }
    resetLocalCallState();
  }, [socket, currentUid, resetLocalCallState]);

  const startCall = useCallback(
    async (targetUser, video = false) => {
      if (callStatusRef.current !== 'idle' || !socket) return;
      const targetUid = targetUser.firebaseUID || targetUser.uid || targetUser.id;
      if (!targetUid) return;

      setCallStatus('dialing');
      setIsVideo(video);
      setRemoteUser({ ...targetUser, uid: targetUid });
      setIsCameraOff(!video);
      currentCallRef.current = targetUid;

      const stream = await webrtc.initLocalStream(video);
      if (!stream) {
        resetLocalCallState();
        toast.error('Failed to access camera/microphone');
        return;
      }

      socket.emit('call_user', {
        to: targetUid,
        from: currentUid,
        name: user?.name || user?.displayName,
        avatar: user?.avatar || user?.photoURL || null,
        isVideo: video,
      });
    },
    [socket, currentUid, user, webrtc, resetLocalCallState],
  );

  const acceptCall = useCallback(async () => {
    if (callStatusRef.current !== 'incoming' || !remoteUser || !socket) return;

    setCallStatus('active');
    currentCallRef.current = remoteUser.uid;

    const stream = await webrtc.initLocalStream(isVideo);
    if (!stream) {
      toast.error('Failed to access camera/microphone');
      endCall();
      return;
    }

    socket.emit('accept_call', { to: remoteUser.uid, from: currentUid });
  }, [remoteUser, isVideo, currentUid, socket, webrtc, endCall]);

  const rejectCall = useCallback(() => {
    if (callStatusRef.current !== 'incoming' || !remoteUser || !socket) return;
    socket.emit('reject_call', { to: remoteUser.uid, from: currentUid });
    resetLocalCallState();
  }, [remoteUser, currentUid, socket, resetLocalCallState]);

  const toggleMute = useCallback(() => {
    const stream = webrtc.localStreamRef.current;
    const audioTrack = stream?.getAudioTracks()?.[0];
    if (audioTrack) {
      const nextEnabled = !audioTrack.enabled;
      audioTrack.enabled = nextEnabled;
      setIsMuted(!nextEnabled);
      toast.success(nextEnabled ? 'Microphone Unmuted' : 'Microphone Muted', {
        id: 'mute-toast',
        icon: nextEnabled ? '🎤' : '🔇',
      });
    }
  }, [webrtc]);

  const toggleCamera = useCallback(() => {
    const stream = webrtc.localStreamRef.current;
    const videoTrack = isVideo ? stream?.getVideoTracks()?.[0] : null;
    if (videoTrack) {
      videoTrack.enabled = !videoTrack.enabled;
      setIsCameraOff(!videoTrack.enabled);
    }
  }, [webrtc, isVideo]);

  useEffect(() => {
    if (!socket) return undefined;

    const onIncomingCall = (data) => {
      if (callStatusRef.current !== 'idle') {
        socket.emit('reject_call', { to: data.from, from: currentUid });
        return;
      }
      setRemoteUser({ uid: data.from, name: data.name, avatar: data.avatar });
      setIsVideo(Boolean(data.isVideo));
      setIsCameraOff(!data.isVideo);
      setCallStatus('incoming');
      currentCallRef.current = data.from;
    };

    const onCallAccepted = async () => {
      setCallStatus('active');
      if (currentCallRef.current) {
        await webrtc.createOffer(currentCallRef.current);
      }
    };

    const onCallRejected = () => {
      toast.error('User rejected the call');
      resetLocalCallState();
    };

    const onWebRTCOffer = async (data) => {
      await webrtc.handleOffer(data.offer, data.from);
    };

    const onWebRTCAnswer = async (data) => {
      await webrtc.handleAnswer(data.answer);
    };

    const onIceCandidate = async (data) => {
      await webrtc.handleIceCandidate(data.candidate);
    };

    const onCallEnded = () => {
      toast('Call ended', { icon: '📞' });
      resetLocalCallState();
    };

    socket.on('incoming_call', onIncomingCall);
    socket.on('call_accepted', onCallAccepted);
    socket.on('call_rejected', onCallRejected);
    socket.on('webrtc_offer', onWebRTCOffer);
    socket.on('webrtc_answer', onWebRTCAnswer);
    socket.on('ice_candidate', onIceCandidate);
    socket.on('call_ended', onCallEnded);

    return () => {
      socket.off('incoming_call', onIncomingCall);
      socket.off('call_accepted', onCallAccepted);
      socket.off('call_rejected', onCallRejected);
      socket.off('webrtc_offer', onWebRTCOffer);
      socket.off('webrtc_answer', onWebRTCAnswer);
      socket.off('ice_candidate', onIceCandidate);
      socket.off('call_ended', onCallEnded);
    };
  }, [socket, currentUid, webrtc, resetLocalCallState]);

  const value = {
    callStatus,
    isVideo,
    remoteUser,
    remoteStream,
    localStream: webrtc.localStream,
    isMuted,
    isCameraOff,
    startCall,
    acceptCall,
    rejectCall,
    endCall,
    toggleMute,
    toggleCamera,
  };

  return <CallingContext.Provider value={value}>{children}</CallingContext.Provider>;
};
