# API Documentation — BIT-CHATHUB (`/api/v1`)

All REST endpoints are mounted under `/api/v1` (with `/api` retained as a compatibility alias).

## Response Envelope

Every response uses a consistent JSON structure:

**Success**
```json
{
  "success": true,
  "data": {},
  "meta": { "limit": 50, "nextCursor": 1710000000000 }
}
```

**Error**
```json
{
  "success": false,
  "error": {
    "code": "FORBIDDEN",
    "message": "You are not a participant of this chat",
    "details": []
  }
}
```

## Authentication
Protected endpoints require `Authorization: Bearer <Firebase ID Token>`.

---

## REST Endpoints

### Health
- `GET /api/v1/health/live` (`GET /health`) — Liveness probe (`200`).
- `GET /api/v1/health/ready` — Dependency readiness (`200` when Firebase Admin is configured, `503` when unconfigured).

### Auth (`/api/v1/auth`)
- `POST /resolve-identifier` *(Rate-limited)* — Body: `{ identifier }`. Resolves a Chat ID to its account email.
- `POST /sync` *(Protected)* — Body: `{ publicKey?, encryptedPrivateKey? }`. Syncs Firebase user with Firestore and assigns a unique `chatId`.
- `GET /me` *(Protected)* — Returns authenticated user profile.
- `PUT /change-password` *(Protected, Rate-limited)* — Body: `{ oldPassword, newPassword, confirmPassword }`.

### Users & Contacts (`/api/v1/users`, Protected)
- `GET /search?query=<chatId>` — Exact case-insensitive search by `chatId`.
- `PUT /profile` — Body: `{ name?, avatar?, avatarFileId? }`. Deletes replaced avatar from ImageKit if `avatarFileId` changed.
- `GET /contacts` — Returns contacts hydrated via batched `findByUids` lookup.
- `POST /contacts` — Body: `{ contact: { firebaseUID | uid | id, ... } }`.
- `DELETE /contacts/:contactUid` — Removes a contact.

### Direct Messages (`/api/v1/messages`, Protected)
- `GET /:chatId?limit=50&before=<timestamp>` — Paginated history (participant-only).
- `DELETE /:chatId` — Clears chat history locally for caller.
- `DELETE /:chatId/:messageId/:type` (`type`: `local` | `global`) — Local hide or sender-only global delete.
- `POST /reset-unread` — Body: `{ contactId }`. Resets unread counter.

### Groups (`/api/v1/groups`, Protected)
- `POST /` — Body: `{ name, members: string[], keyMap?: Record<uid, { wrappedKey, iv }> }`.
- `GET /` — Lists groups for authenticated user.
- `GET /:groupId/members` — Member-only endpoint returning hydrated member list.
- `POST /:groupId/members` — Member-only endpoint. Body: `{ newMemberUid, wrappedKey? }`.
- `GET /:groupId/key` — Returns caller's wrapped symmetric group key and wrapper's public key.
- `GET /:groupId/messages?limit=50&before=<timestamp>` — Member-only paginated group messages.
- `DELETE /:groupId/messages` — Clears group messages locally for caller.
- `DELETE /:groupId/messages/:messageId/:type` (`local` | `global`) — Local hide or sender-only global delete.

### Media Uploads (`/api/v1/upload`, Protected, Rate-limited)
- `POST /?skipTrack=true|false` — `multipart/form-data` field `image`. Validates MIME (`image/jpeg`, `image/png`, `image/webp`, `image/gif`, `audio/webm`, `audio/ogg`, `audio/mp4`, `audio/mpeg`) and `UPLOAD_MAX_BYTES` (default 5 MB).

---

## Socket.IO Events (Authenticated via `auth: { token }`)

| Direction | Event | Payload / Notes |
|---|---|---|
| Client -> Server | `join` | Ack returns `{ ok, uid, onlineUsers }` |
| Client -> Server | `join_chat_room` | `chatId` (participant verified) |
| Client -> Server | `join_group` | `groupId` (membership verified) |
| Client -> Server | `send_message` | `{ targetUid, text?, encryptedText?, iv?, imageUrl?, audioUrl?, stickerUrl?, messageType?, clientMessageId?, isViewOnce? }` |
| Client -> Server | `send_group_message` | `{ groupId, text?, encryptedText?, iv?, ..., clientMessageId? }` |
| Client -> Server | `mark_read` | `{ chatId, senderUid }` |
| Client -> Server | `mark_opened` | `{ chatId, messageId, isGroup }` |
| Client -> Server | `typing` | `{ chatId, targetUid?, isGroup?, isTyping }` |
| Client -> Server | `call_user` / `accept_call` / `reject_call` / `webrtc_offer` / `webrtc_answer` / `ice_candidate` / `end_call` | Relays WebRTC signaling to `user:{to}` with server-verified `from` |
| Client -> Server | `create_game` / `join_game` / `make_move` / `set_target_number` / `make_guess` | Server-authoritative game state with sanitized broadcasts |
| Server -> Client | `receive_message`, `receive_group_message`, `message_persistence_success`, `message_deleted`, `messages_read`, `message_opened`, `contacts_updated`, `groups_updated`, `profile_updated`, `presence_update`, `game_created`, `game_update`, `game_error` | Scoped to authorized user/chat/group/game rooms |
