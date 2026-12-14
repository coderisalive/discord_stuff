# Live Screen Sharing Architecture — BIT-CHATHUB

## 1. Design Goals

Deliver Discord-style 1:1 live screen sharing (screen / window / browser tab + optional browser/system audio + microphone + webcam + fullscreen + connection quality indicator) integrated directly into BIT-CHATHUB using native WebRTC and Socket.IO signaling.

## 2. WebRTC Signaling & Media Architecture

```mermaid
flowchart TD
    Presenter["Presenter Browser<br/>getDisplayMedia + getUserMedia"]
    Viewer["Viewer Browser<br/>RTCPeerConnection + MediaDisplay"]
    WS["Socket.IO Server (screen:* Handlers)"]
    Svc["ScreenShareService (Room & Membership Registry)"]
    STUN["STUN / TURN Servers (Env-Driven)"]

    Presenter <-->|"screen:join / offer / ice-candidate / stop"| WS
    Viewer <-->|"screen:join / answer / ice-candidate / leave"| WS
    WS --> Svc
    Presenter <-->|"P2P Media (Video + Audio) + RTCDataChannel"| Viewer
    Presenter -.->|"ICE / Relay"| STUN
    Viewer -.->|"ICE / Relay"| STUN
```

## 3. Signaling & ICE Restart Sequence

```mermaid
sequenceDiagram
    participant P as Presenter
    participant WS as Socket.IO (screen:*)
    participant V as Viewer

    P->>WS: screen:join { roomId, targetUid }
    V->>WS: screen:join { roomId }
    P->>P: getDisplayMedia() + optional mic/cam tracks
    P->>WS: screen:offer { roomId, to: viewerUid, offer }
    WS-->>V: screen:offer { roomId, from: presenterUid, offer }
    V->>WS: screen:answer { roomId, to: presenterUid, answer }
    WS-->>P: screen:answer { roomId, from: viewerUid, answer }
    P<-->V: screen:ice-candidate exchange
    Note over P,V: P2P stream active + RTCDataChannel("control")

    alt ICE connection becomes disconnected/failed
        P->>P: createOffer({ iceRestart: true })
        P->>WS: screen:offer { roomId, to: viewerUid, offer, iceRestart: true }
        WS-->>V: screen:offer
        V->>WS: screen:answer
    end

    P->>WS: screen:stop { roomId }
    WS-->>V: screen:stop { roomId, from: presenterUid }
```

## 4. Browser Audio Capture Limitations

- **Tab audio**: Supported reliably in Chromium-based browsers (Chrome, Edge) when "Share tab audio" is checked in `getDisplayMedia`.
- **Entire screen / system audio**: Supported on Windows/ChromeOS in Chromium browsers when "Share system audio" is enabled; **not supported or restricted** on macOS (without virtual audio routing) and Safari/Firefox for full-system capture.
- **UI mitigation**: The interface separates **Screen/System Audio** (attached to `getDisplayMedia` stream when present) from **Microphone Audio** (separate `getUserMedia` audio track) and displays a clear badge indicating whether screen audio is active or unavailable.

## 5. Future Multi-Party SFU Extensibility (LiveKit / mediasoup)

For 1:1 sharing, peer-to-peer WebRTC avoids media server bandwidth costs and minimizes latency. If BIT-CHATHUB scales screen sharing to 4+ concurrent viewers in group rooms:
- **P2P limitation**: Presenter uplink bandwidth scales linearly ($O(N)$ encodes/uploads for $N$ viewers).
- **SFU evaluation**:
  - **LiveKit** (recommended for faster time-to-production): Managed or self-hosted Go SFU with built-in simulcast, token auth, adaptive stream quality, and React SDK.
  - **mediasoup** (recommended if deep Node.js C++ worker control is needed): Embeds SFU routers inside Node workers.
- **Interface boundary**: `useScreenShare` abstracts transport behind signaling + peer-session callbacks so replacing the 1:1 `RTCPeerConnection` manager with an SFU room client requires zero changes to `ScreenSharePanel` UI or `screen:*` room authorization semantics.
