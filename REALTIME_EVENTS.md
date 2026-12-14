# Real-Time Socket.IO Events — Watch Party & Screen Sharing

All connections authenticate via `socketAuth.js` (Firebase ID token in `socket.handshake.auth.token`). Every handler reads `socket.data.user.uid` as the authoritative user identity and validates payloads with Zod.

---

## 1. Watch Party Events (`movie:*`)

| Direction | Event | Payload | Validation & Authorization |
|---|---|---|---|
| Client -> Server | `movie:room:create` | `{ title?, movieId?, maxParticipants? }` | Authenticated user becomes `hostId` |
| Client -> Server | `movie:room:join` | `{ roomId?, roomCode? }` | Authenticated user added if room not full/closed; joins `watchparty:{roomId}` |
| Client -> Server | `movie:room:leave` | `{ roomId }` | Member only; transfers/handles host disconnect |
| Client -> Server | `movie:upload:complete` | `{ roomId, movieId }` | Host only; binds verified movie & transitions to `AVAILABLE` |
| Client -> Server | `movie:download:progress` | `{ roomId, status, progress, bytesPerSecond? }` | Room member only; relays progress to room |
| Client -> Server | `movie:ready` | `{ roomId, verified, ready }` | Room member only; requires `verified === true` to set `ready = true`; transitions room to `READY` when all members ready |
| Client -> Server | `movie:play` | `{ roomId, position, eventId? }` | Host only; requires room in `READY`/`PAUSED`/`ENDED` |
| Client -> Server | `movie:pause` | `{ roomId, position, eventId? }` | Host only; requires room in `PLAYING` |
| Client -> Server | `movie:seek` | `{ roomId, position, eventId? }` | Host only; requires `READY`/`PLAYING`/`PAUSED`/`ENDED` |
| Client -> Server | `movie:rate` | `{ roomId, playbackRate, position, eventId? }` | Host only; `0.25 <= playbackRate <= 4` |
| Client -> Server | `movie:ended` | `{ roomId, eventId? }` | Host only; transitions to `ENDED` |
| Client -> Server | `movie:sync:request` | `{ roomId }` | Member only; returns authoritative snapshot for reconnect |
| Client -> Server | `movie:ping` | `{ clientSentAt }` | Any authenticated socket; replies `movie:pong` with `serverTime` |
| Server -> Client | `movie:state` | `{ room, participants, playback, serverTime }` | Emitted to `watchparty:{roomId}` on join, state change, and playback commands |
| Server -> Client | `movie:sync` | `{ roomId, expectedPosition, isPlaying, playbackRate, sequenceNumber, serverTime }` | Periodic 2s drift-correction heartbeat while `PLAYING` |
| Server -> Client | `movie:error` | `{ code, message }` | Centralized socket error feedback |

---

## 2. Live Screen Sharing Events (`screen:*`)

| Direction | Event | Payload | Validation & Authorization |
|---|---|---|---|
| Client -> Server | `screen:join` | `{ roomId, targetUid? }` | Authenticated participant; joins `screenshare:{roomId}` |
| Client -> Server | `screen:leave` | `{ roomId }` | Room participant; notifies peer and cleans up if empty |
| Client -> Server | `screen:offer` | `{ roomId, to, offer, iceRestart? }` | Room participant; `from` overwritten with `socket.data.user.uid` |
| Client -> Server | `screen:answer` | `{ roomId, to, answer }` | Room participant; `from` overwritten with `socket.data.user.uid` |
| Client -> Server | `screen:ice-candidate` | `{ roomId, to, candidate }` | Room participant; `from` overwritten with `socket.data.user.uid` |
| Client -> Server | `screen:stop` | `{ roomId }` | Room participant; notifies room sharing stopped |
| Client -> Server | `screen:participant-update` | `{ roomId, micMuted, cameraOn, screenSharing, hasSystemAudio }` | Room participant; updates participant media state in room |
| Server -> Client | `screen:room-state` | `{ roomId, participants }` | Emitted to `screenshare:{roomId}` on join/leave/media toggle |
| Server -> Client | `screen:error` | `{ code, message }` | Centralized socket error feedback |
