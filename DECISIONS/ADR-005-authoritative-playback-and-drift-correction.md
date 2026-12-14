# ADR-005: Authoritative Server Playback State & Dual-Mode Drift Correction

- **Status**: Accepted
- **Context**: Client clocks differ and network jitter varies. Transmitting raw video frames over Socket.IO is prohibitively expensive, while naive client-to-client play/seek relaying causes feedback loops and gradual A/V desync.
- **Decision**: Keep an authoritative server-side playback state (`currentPosition`, `isPlaying`, `playbackRate`, `lastStateUpdateAt`, `sequenceNumber`, `lastEventId`) with RTT clock-offset estimation (`movie:ping`/`movie:pong`) and 2-second heartbeat ticks (`movie:sync`). Clients apply soft `playbackRate` nudges for small drift (`0.15s–0.6s`) and hard seeks for larger drift (`>0.6s`), guarding remote updates with an `isRemoteSync` flag.
- **Alternatives Considered**: Writing every playback tick to Firestore. Rejected due to high latency and excessive Firestore write costs.
- **Trade-offs**: Transient playback ticks live in server memory; scaling to multiple backend instances requires sticky sessions or Redis-backed state alongside `@socket.io/redis-adapter`.
