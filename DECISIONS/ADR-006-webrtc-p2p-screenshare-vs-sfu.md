# ADR-006: Native 1:1 WebRTC Screen Sharing with SFU-Ready Abstraction

- **Status**: Accepted
- **Context**: Screen sharing initially targets 1:1 sessions (one presenter, one viewer) with low latency, system/tab audio where supported, mic, webcam, and ICE restart.
- **Decision**: Use native browser `RTCPeerConnection` + `getDisplayMedia` + `getUserMedia` + `RTCDataChannel` orchestrated over authenticated `screen:*` Socket.IO events, with environment-driven STUN/TURN configuration. Defer introducing an SFU (LiveKit or mediasoup) until multi-viewer group screen sharing is required.
- **Alternatives Considered**: Deploying LiveKit or mediasoup immediately. Rejected under YAGNI/KISS since 1:1 WebRTC provides lower latency and zero extra infrastructure while keeping UI and room authorization decoupled from peer connection internals.
- **Trade-offs**: Presenter uplink scales linearly if expanded beyond 1:1 without later swapping in an SFU client.
