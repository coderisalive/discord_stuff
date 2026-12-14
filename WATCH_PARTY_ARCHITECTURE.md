# Watch Party Architecture — BIT-CHATHUB

## 1. Existing Codebase Audit & Integration Points

Before introducing **Synchronized Movie Watch Party**, we audited the existing BIT-CHATHUB architecture:

- **Backend Composition (`backend/src/app.js`)**: Dependency-injected modular monolith (`domain/`, `repositories/`, `services/`, `http/`, `realtime/`, `infrastructure/`). Watch Party integrates directly as new bounded modules (`watchPartyRoomService`, `movieUploadService`, `watchPartyPlaybackEngine`) without disturbing chat, group, auth, or calling paths.
- **Socket.IO (`backend/src/realtime/socketServer.js`)**: Already enforces Firebase ID token verification in `socketAuth.js` and exposes `socket.data.user.uid` plus room helpers (`ROOMS`). Watch Party attaches a dedicated `movie:*` handler (`movieHandler.js`) using `ROOMS.watchParty(roomId)`.
- **Media Uploads (`uploadService.js`)**: Existing ImageKit pipeline is designed for <5 MB ephemeral chat images/audio. Large movie files (hundreds of MB to GBs) require chunked resumable HTTP uploads, binary magic-byte validation, `ffprobe` inspection, and `Range` (`206`) streaming downloads—so a dedicated `movieStorage` port and `movieUploadService` are introduced.
- **Frontend (`AuthContext`, `SocketContext`, `ChatHeader`, `MessageBubble`)**: Watch Party connects to the authenticated `socket` from `SocketContext`, adds a launch trigger in `ChatHeader`, and supports chat invite cards (`type: 'watch_party_invite'`) inside `MessageBubble`.

---

## 2. High-Level Watch Party Architecture

```mermaid
flowchart TD
    Host["Host Browser (Video + Uploader + Sync)"]
    Guest["Participant Browser (OPFS/IDB + Video + Sync)"]
    API["Express REST (/api/v1/watch-party)"]
    WS["Socket.IO (movie:* Namespace Events)"]
    Storage["MovieStorage Port (Local Disk / S3-Compatible)"]
    FF["FFprobe / Container Inspector"]
    DB["Cloud Firestore (Rooms, Movies, Participants)"]
    Playback["Authoritative Playback Engine (In-Memory + Checkpoints)"]

    Host -->|"Chunked Upload + SHA-256"| API
    API -->|"Stream Write"| Storage
    API -->|"Extract Duration/Codec/Res"| FF
    API -->|"Persist Metadata"| DB
    Guest -->|"Short-Lived HMAC Token + Range 206"| API
    API -->|"Stream Read"| Storage
    Host <-->|"movie:play/pause/seek/sync"| WS
    Guest <-->|"movie:download:progress/ready/sync"| WS
    WS --> Playback
    Playback -->|"Room State Checkpoints"| DB
```

---

## 3. Room State Machine

```mermaid
stateDiagram-v2
    [*] --> CREATED
    CREATED --> UPLOADING : Host initiates movie upload
    UPLOADING --> AVAILABLE : Upload completed & SHA-256 + FFprobe verified
    AVAILABLE --> DOWNLOADING : Participant starts downloading
    DOWNLOADING --> WAITING_FOR_READY : Participant download verified (SHA-256 match)
    WAITING_FOR_READY --> READY : All participants marked Ready Together
    READY --> PLAYING : Host starts playback
    PLAYING --> PAUSED : Host pauses
    PAUSED --> PLAYING : Host resumes
    PLAYING --> ENDED : Media reaches duration / ended
    PAUSED --> ENDED : Host ends session
    ENDED --> PLAYING : Host seeks / replays
    CREATED --> CLOSED : Host closes or TTL expires
    UPLOADING --> CLOSED : Host closes or TTL expires
    AVAILABLE --> CLOSED : Host closes or TTL expires
    DOWNLOADING --> CLOSED : Host closes or TTL expires
    WAITING_FOR_READY --> CLOSED : Host closes or TTL expires
    READY --> CLOSED : Host closes or TTL expires
    PLAYING --> CLOSED : Host closes / disconnects past grace
    PAUSED --> CLOSED : Host closes / disconnects past grace
    ENDED --> CLOSED : Host closes or TTL expires
```

Invalid transitions (such as `CREATED -> PLAYING` or `DOWNLOADING -> PLAYING`) are rejected atomically by `watchPartyStateMachine.js`.

---

## 4. Authoritative Synchronized Playback & Drift Correction

```mermaid
sequenceDiagram
    participant Host as Host Browser
    participant WS as Socket.IO Server
    participant Engine as Playback Engine
    participant Guest as Participant Browser

    Guest->>WS: movie:ping (clientSentAt)
    WS-->>Guest: movie:pong (clientSentAt, serverTime)
    Note over Guest: Estimates serverClockOffset = serverTime + rtt/2 - now

    Host->>WS: movie:play { roomId, position, eventId }
    WS->>Engine: Validate host + READY/PAUSED + idempotency(eventId)
    Engine-->>WS: Authoritative State (seq++, isPlaying=true, updatedAt)
    WS-->>Host: movie:state (authoritativeState)
    WS-->>Guest: movie:state (authoritativeState)
    Note over Guest: Sets isRemoteSync=true (suppresses outbound emit)<br/>Plays at expectedPosition

    loop Every 2s while PLAYING
        WS-->>Host: movie:sync (expectedPosition, seq, serverTime)
        WS-->>Guest: movie:sync (expectedPosition, seq, serverTime)
        Note over Guest: drift = video.currentTime - expectedPosition<br/>|drift| <= 0.15s -> GREEN (Synced)<br/>0.15s < |drift| <= 0.60s -> YELLOW (nudge playbackRate)<br/>|drift| > 0.60s -> YELLOW (seek to expectedPosition)
    end
```

---

## 5. Chunked Upload & Streaming Download Flows

- **Upload**: Frontend splits the selected movie into 2 MB chunks (`movieUploader.js`), sends `POST /uploads/init`, uploads chunks with retry (up to 3 exponential retries per chunk) and abort support (`AbortController`), supports resuming via `GET /uploads/:uploadId/status`, and finalizes with `POST /uploads/:uploadId/complete`. Backend assembles sequentially via Node streams, computes SHA-256 on the fly, verifies binary container magic bytes, runs `ffprobe`, and marks the room `AVAILABLE`.
- **Download**: Participant requests an expiring HMAC download token (`POST /rooms/:roomId/download-token`), streams chunks via HTTP `Range` (`206 Partial Content`) into **OPFS** (or chunked IndexedDB fallback in `movieLocalStore.js`) without loading the whole movie in RAM, computes incremental SHA-256, verifies against `movie.sha256`, and only then allows marking `ready = true`.
