import React, { useRef } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createHash } from 'node:crypto';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { createStreamingSha256, computeBlobSha256 } from '../utils/sha256Stream';
import { useWatchPartySync } from '../hooks/useWatchPartySync';
import WatchPartyModal from '../components/watchparty/WatchPartyModal';
import ScreenShareModal from '../components/screenshare/ScreenShareModal';

const createMockSocket = () => {
  const listeners = new Map();
  return {
    emit: vi.fn(),
    on: vi.fn((event, cb) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(cb);
    }),
    off: vi.fn((event, cb) => {
      listeners.get(event)?.delete(cb);
    }),
    trigger: (event, payload) => {
      listeners.get(event)?.forEach((cb) => cb(payload));
    },
  };
};

describe('Watch Party & Screen Sharing frontend unit and component tests', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('computes streaming SHA-256 identically to Node crypto across chunk boundaries', async () => {
    const data = new Uint8Array(150_000);
    for (let i = 0; i < data.length; i += 1) data[i] = (i * 31) % 256;

    const expected = createHash('sha256').update(data).digest('hex');

    const hasher = createStreamingSha256();
    hasher.update(data.subarray(0, 12345));
    hasher.update(data.subarray(12345, 70001));
    hasher.update(data.subarray(70001));
    expect(hasher.digestHex()).toBe(expected);

    const blob = new Blob([data]);
    expect(await computeBlobSha256(blob)).toBe(expected);
  });

  it('corrects drift smoothly or via seek without causing outbound sync loops', async () => {
    const socket = createMockSocket();
    const fakeVideo = {
      currentTime: 10,
      playbackRate: 1,
      paused: false,
      play: vi.fn(async () => {}),
      pause: vi.fn(),
    };

    const SyncHarness = ({ connected = true, playback }) => {
      const ref = useRef(fakeVideo);
      const { syncStatus } = useWatchPartySync({
        videoRef: ref,
        socket,
        isConnected: connected,
        roomState: { room: { roomId: 'wp1', status: 'PLAYING' }, playback },
        isHost: false,
        clockOffsetMs: 0,
      });
      return <div data-testid="sync-status">{syncStatus}</div>;
    };

    const now = Date.now();
    const { rerender } = render(
      <SyncHarness
        connected
        playback={{
          currentPosition: 10,
          isPlaying: true,
          playbackRate: 1,
          lastStateUpdateAt: now,
          sequenceNumber: 1,
        }}
      />,
    );

    expect(screen.getByTestId('sync-status')).toHaveTextContent('synced');
    // Remote sync must not emit movie:play / movie:seek back to server
    expect(socket.emit).not.toHaveBeenCalledWith('movie:play', expect.anything());

    // Small drift (+0.35s ahead) -> gentle playbackRate nudge down
    fakeVideo.currentTime = 12.35;
    act(() => {
      socket.trigger('movie:sync', {
        roomId: 'wp1',
        expectedPosition: 12.0,
        isPlaying: true,
        playbackRate: 1,
        serverTime: Date.now(),
      });
    });
    expect(fakeVideo.playbackRate).toBeLessThan(1);

    // Large drift (+3.0s) -> hard seek back to authoritative position
    fakeVideo.currentTime = 15.0;
    act(() => {
      socket.trigger('movie:sync', {
        roomId: 'wp1',
        expectedPosition: 12.0,
        isPlaying: true,
        playbackRate: 1,
        serverTime: Date.now(),
      });
    });
    expect(fakeVideo.currentTime).toBeCloseTo(12.0, 1);

    // Disconnected -> RED status
    rerender(<SyncHarness connected={false} playback={null} />);
    expect(screen.getByTestId('sync-status')).toHaveTextContent('disconnected');
  });

  it('renders WatchPartyModal with locked Ready Together & Invite button for unverified guest', () => {
    const socket = createMockSocket();
    const onInvite = vi.fn();
    const initialRoom = {
      room: {
        roomId: 'wp-1',
        roomCode: 'WP-ABC123',
        hostId: 'host1',
        title: 'Friday Movie Night',
        status: 'AVAILABLE',
      },
      movie: {
        movieId: 'mov-1',
        originalFileName: 'trailer.mp4',
        fileSize: 10485760,
        resolution: '1920x1080',
        videoCodec: 'h264',
        sha256: 'deadbeef'.repeat(8),
      },
      participants: [
        { userId: 'host1', name: 'Alice', isHost: true, verified: true, ready: true },
        { userId: 'guest1', name: 'Bob', isHost: false, verified: false, ready: false, downloadStatus: 'idle' },
      ],
      playback: { currentPosition: 0, isPlaying: false, playbackRate: 1, lastStateUpdateAt: Date.now(), sequenceNumber: 0 },
    };

    render(
      <WatchPartyModal
        socket={socket}
        isConnected
        currentUid="guest1"
        initialRoom={initialRoom}
        onInviteChat={onInvite}
        onClose={() => {}}
      />,
    );

    expect(screen.getByText(/Friday Movie Night/)).toBeInTheDocument();
    expect(screen.getByText('WP-ABC123')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Download & Verify Movie/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Open Local File/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Ready Together/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Play/i })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: /Invite Friend/i }));
    expect(onInvite).toHaveBeenCalledWith({ roomId: 'wp-1', roomCode: 'WP-ABC123' });
  });

  it('verifies a guest local device movie file by SHA-256 and unlocks Ready Together + Save Copy to Device', async () => {
    const socket = createMockSocket();
    const bytes = new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112, 109, 112, 52, 50]);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const createObjUrlSpy = vi
      .spyOn(URL, 'createObjectURL')
      .mockReturnValue('blob:http://localhost/local-movie');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    const initialRoom = {
      room: {
        roomId: 'wp-2',
        roomCode: 'WP-DEV001',
        hostId: 'host1',
        title: 'Local Sync Test',
        status: 'AVAILABLE',
      },
      movie: {
        movieId: 'mov-2',
        originalFileName: 'local-movie.mp4',
        fileSize: bytes.byteLength,
        sha256,
      },
      participants: [
        { userId: 'host1', name: 'Alice', isHost: true, verified: true, ready: true },
        { userId: 'guest1', name: 'Bob', isHost: false, verified: false, ready: false, downloadStatus: 'idle' },
      ],
      playback: { currentPosition: 0, isPlaying: false, playbackRate: 1, lastStateUpdateAt: Date.now(), sequenceNumber: 0 },
    };

    const { container } = render(
      <WatchPartyModal
        socket={socket}
        isConnected
        currentUid="guest1"
        initialRoom={initialRoom}
        onClose={() => {}}
      />,
    );

    const fileInput = container.querySelector('input[type="file"]');
    const localFile = new File([bytes], 'local-movie.mp4', { type: 'video/mp4' });
    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [localFile] } });
    });

    expect(createObjUrlSpy).toHaveBeenCalled();
    expect(socket.emit).toHaveBeenCalledWith('movie:ready', {
      roomId: 'wp-2',
      verified: true,
      ready: false,
    });
    expect(screen.getByRole('button', { name: /Ready Together/i })).not.toBeDisabled();
    expect(screen.getByRole('button', { name: /Save Copy to Device/i })).toBeInTheDocument();
  });

  it('handles ScreenShareModal WebRTC permission denial and offer/stop flow', async () => {
    const socket = createMockSocket();

    // Mock RTCPeerConnection enforcing WebRTC's real duplicate-track InvalidAccessError
    const senders = [];
    const fakePc = {
      addTrack: vi.fn((track) => {
        if (senders.some((s) => s.track === track)) {
          const err = new Error('A sender already exists for the track');
          err.name = 'InvalidAccessError';
          throw err;
        }
        const sender = { track };
        senders.push(sender);
        return sender;
      }),
      removeTrack: vi.fn((sender) => {
        const idx = senders.indexOf(sender);
        if (idx >= 0) senders.splice(idx, 1);
      }),
      getSenders: vi.fn(() => senders),
      createDataChannel: vi.fn(() => ({ close: vi.fn() })),
      createOffer: vi.fn(async () => ({ type: 'offer', sdp: 'v=0' })),
      createAnswer: vi.fn(async () => ({ type: 'answer', sdp: 'v=0' })),
      setLocalDescription: vi.fn(async () => {}),
      setRemoteDescription: vi.fn(async () => {}),
      addIceCandidate: vi.fn(async () => {}),
      close: vi.fn(),
      remoteDescription: null,
    };
    globalThis.RTCPeerConnection = vi.fn(function MockPC() {
      return fakePc;
    });
    globalThis.RTCSessionDescription = vi.fn((d) => d);
    globalThis.RTCIceCandidate = vi.fn((c) => c);
    globalThis.MediaStream = vi.fn(function MockMediaStream(tracks = []) {
      return { getTracks: () => tracks, addTrack: vi.fn() };
    });

    // 1. Permission denied case
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getDisplayMedia: vi.fn(async () => {
          const err = new Error('Permission denied');
          err.name = 'NotAllowedError';
          throw err;
        }),
        getUserMedia: vi.fn(),
      },
    });

    const onClose = vi.fn();
    render(
      <ScreenShareModal
        socket={socket}
        roomId="ss_1"
        currentUid="u1"
        onInviteChat={() => {}}
        onClose={onClose}
      />,
    );

    expect(socket.emit).toHaveBeenCalledWith('screen:join', { roomId: 'ss_1' });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Share Screen/i }));
    });
    expect(screen.getByText(/Screen sharing permission was denied/i)).toBeInTheDocument();

    // 2. Successful screen share + offer exchange + stop
    const fakeTrack = { stop: vi.fn(), kind: 'video', onended: null };
    const fakeStream = {
      getTracks: () => [fakeTrack],
      getVideoTracks: () => [fakeTrack],
      getAudioTracks: () => [],
    };
    navigator.mediaDevices.getDisplayMedia = vi.fn(async () => fakeStream);

    act(() => {
      socket.trigger('screen:room-state', {
        roomId: 'ss_1',
        participants: [
          { uid: 'u1', name: 'Alice', isHost: true },
          { uid: 'u2', name: 'Bob', isHost: false },
        ],
      });
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Share Screen/i }));
    });

    expect(socket.emit).toHaveBeenCalledWith(
      'screen:offer',
      expect.objectContaining({ roomId: 'ss_1', to: 'u2' }),
    );

    // Stop sharing
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Stop Sharing/i }));
    });
    expect(fakeTrack.stop).toHaveBeenCalled();
    expect(socket.emit).toHaveBeenCalledWith('screen:stop', { roomId: 'ss_1' });
  });

  it('supports in-room Watch Party chat minimize/maximize and player minimize/maximize', async () => {
    const socket = createMockSocket();
    const onSendChatMessage = vi.fn(async () => {});
    const initialRoom = {
      room: {
        roomId: 'wp-chat',
        roomCode: 'WP-CHAT1',
        hostId: 'u1',
        title: 'Saturday Screening',
        status: 'CREATED',
      },
      movie: null,
      participants: [{ userId: 'u1', name: 'Alice', isHost: true, verified: false, ready: false }],
      playback: { currentPosition: 0, isPlaying: false, playbackRate: 1, lastStateUpdateAt: Date.now(), sequenceNumber: 0 },
    };

    const messages = [{ id: 'm1', senderId: 'u2', senderName: 'Bob', text: 'Grabbed snacks', time: '8:00 pm' }];

    const { rerender } = render(
      <WatchPartyModal
        socket={socket}
        isConnected
        currentUid="u1"
        initialRoom={initialRoom}
        chatName="Bob"
        chatMessages={messages}
        onSendChatMessage={onSendChatMessage}
        onClose={() => {}}
      />,
    );

    expect(screen.getByText('Grabbed snacks')).toBeInTheDocument();

    const input = screen.getByLabelText('Message in Watch Party chat');
    fireEvent.change(input, { target: { value: 'Starting in 10 seconds' } });
    await act(async () => {
      fireEvent.submit(input.closest('form'));
    });
    expect(onSendChatMessage).toHaveBeenCalledWith({ text: 'Starting in 10 seconds' });

    // Minimize chat and confirm unread pill appears on new incoming message
    fireEvent.click(screen.getByRole('button', { name: 'Minimize chat' }));
    expect(screen.queryByLabelText('Message in Watch Party chat')).not.toBeInTheDocument();

    rerender(
      <WatchPartyModal
        socket={socket}
        isConnected
        currentUid="u1"
        initialRoom={initialRoom}
        chatName="Bob"
        chatMessages={[
          ...messages,
          { id: 'm2', senderId: 'u2', senderName: 'Bob', text: 'Ready now', time: '8:01 pm' },
        ]}
        onSendChatMessage={onSendChatMessage}
        onClose={() => {}}
      />,
    );
    expect(screen.getByLabelText('1 unread messages')).toBeInTheDocument();

    // Maximize chat
    fireEvent.click(screen.getByRole('button', { name: 'Maximize chat' }));
    expect(screen.getByText('Ready now')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Restore chat size' })).toBeInTheDocument();

    // Minimize Watch Party player to floating mini-player and maximize back
    fireEvent.click(screen.getByRole('button', { name: 'Minimize Watch Party' }));
    expect(screen.getByRole('dialog', { name: 'Watch Party' })).toHaveClass('is-minimized');

    fireEvent.click(screen.getByRole('button', { name: 'Maximize Watch Party' }));
    expect(screen.getByRole('dialog', { name: 'Watch Party' })).not.toHaveClass('is-minimized');
  });
});
