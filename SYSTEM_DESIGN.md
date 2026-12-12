# System Design — BIT-CHATHUB

## 1. System Overview

BIT-CHATHUB is designed as a real-time messaging platform supporting 1:1 E2EE chats, E2EE group chats, ephemeral view-once media/messages, voice notes, WebRTC voice/video calling, and real-time mini-games.

## 2. Authentication Flow

```mermaid
sequenceDiagram
    actor User
    participant SPA as React SPA
    participant FB as Firebase Auth
    participant API as Express API (/api/v1)
    participant DB as Cloud Firestore

    User->>SPA: Login (Email or Chat ID + Password)
    alt Identifier is Chat ID
        SPA->>API: POST /api/v1/auth/resolve-identifier
        API->>DB: Query users where chatId == id
        DB-->>API: User email
        API-->>SPA: { success: true, data: { email } }
    end
    SPA->>FB: signInWithEmailAndPassword(email, password)
    FB-->>SPA: Firebase User + ID Token (JWT)
    SPA->>API: POST /api/v1/auth/sync (Bearer Token)
    API->>FB: auth.verifyIdToken(token)
    API->>DB: Upsert/Fetch users/{uid}
    API-->>SPA: User Profile + encryptedPrivateKey (if any)
    SPA->>SPA: Check IndexedDB key "identity:{uid}"
    alt Key missing and backup exists
        SPA-->>User: Show RecoveryModal (PBKDF2 Decrypt)
    end
```

## 3. Message Sending & Persistence Flow

```mermaid
sequenceDiagram
    actor Sender
    participant SenderUI as Sender SPA
    participant Socket as Socket.IO Server
    participant ChatSvc as ChatService
    participant DB as Cloud Firestore
    participant RecvUI as Recipient SPA

    Sender->>SenderUI: Send message (clientMessageId generated)
    SenderUI->>SenderUI: Derive ECDH+HKDF AES-GCM key & encrypt
    SenderUI->>Socket: emit("send_message", { targetUid, encryptedText, iv, clientMessageId })
    Socket->>ChatSvc: sendDirectMessage(socket.data.user.uid, payload)
    ChatSvc->>DB: Check duplicate by clientMessageId
    alt New message
        ChatSvc->>DB: Atomic batch: add message + update sender/recipient contacts
        DB-->>ChatSvc: Real Firestore message ID
        ChatSvc-->>Socket: { chatId, message, duplicate: false }
        Socket-->>SenderUI: emit("message_persistence_success", { tempId, realId })
        Socket-->>RecvUI: emit("receive_message", relayPayload)
        Socket-->>RecvUI: emit("contacts_updated")
    else Duplicate retry
        ChatSvc-->>Socket: { chatId, message, duplicate: true }
        Socket-->>SenderUI: emit("message_persistence_success", { tempId, realId, duplicate: true })
    end
```

## 4. WebSocket Communication & Signaling

```mermaid
sequenceDiagram
    participant ClientA as Caller SPA
    participant WS as Socket.IO Server
    participant ClientB as Callee SPA

    ClientA->>WS: Connect with auth: { token }
    WS->>WS: socketAuth verifies Firebase ID token -> socket.data.user.uid
    WS->>WS: Join room "user:{uidA}" & update multi-tab presence
    ClientA->>WS: emit("call_user", { to: uidB, isVideo })
    WS-->>ClientB: emit("incoming_call", { from: uidA, name, isVideo })
    ClientB->>WS: emit("accept_call", { to: uidA })
    WS-->>ClientA: emit("call_accepted", { from: uidB })
    ClientA->>WS: emit("webrtc_offer", { to: uidB, offer })
    WS-->>ClientB: emit("webrtc_offer", { from: uidA, offer })
    ClientB->>WS: emit("webrtc_answer", { to: uidA, answer })
    WS-->>ClientA: emit("webrtc_answer", { from: uidB, answer })
    ClientA->>WS: emit("ice_candidate", { to: uidB, candidate })
    WS-->>ClientB: emit("ice_candidate", { from: uidA, candidate })
```

## 5. Reconnection & Synchronization Flow

```mermaid
sequenceDiagram
    participant Client as React SPA
    participant FB as Firebase Auth
    participant WS as Socket.IO Server
    participant API as REST API (/api/v1)

    Client->>WS: Network drop -> disconnect
    WS->>WS: Remove socketId from activeSocketsByUser[uid]
    Note over Client: Socket.IO exponential backoff (1s - 10s)
    Client->>FB: currentUser.getIdToken() on reconnect_attempt
    FB-->>Client: Fresh ID Token
    Client->>WS: Reconnect with fresh auth.token
    WS->>WS: Verify token & rejoin user:{uid}
    Client->>WS: Re-emit join_chat_room / join_group for active chat
    Client->>API: Fetch paginated history (if missed) & retry unacked clientMessageId
```

## 6. Delivery Guarantees & Limitations

- **Guarantee Model**: **At-least-once delivery with idempotent persistence**. Clients attach a unique `clientMessageId` per message; the server queries `clientMessageId` before creating a Firestore message document so network retries do not produce duplicate stored messages.
- **Explicit Limitation**: Exactly-once end-to-end delivery across arbitrary client crashes before acknowledgment is not claimed. If a client disconnects before receiving `message_persistence_success`, retrying with the same `clientMessageId` converges safely without duplicating persistence; messages sent while a recipient is offline are retrieved from Firestore via paginated `GET /api/v1/messages/:chatId` on reconnect.

## 7. Scalability Strategy

| Concurrency Tier | Bottleneck Profile | Implemented / Recommended Strategy |
|---|---|---|
| ~100 users | Single Node process + Firestore | Single modular monolith instance, cursor-paginated queries (`limit=50`), batched `getAll()` user lookups |
| ~1,000 users | WebSocket fan-out & ImageKit cleanup | Room-scoped emissions (`user:{uid}`, `group:{id}`), TTL game eviction (`GAME_TTL_MS`), rate limiting |
| ~10,000+ users | Single-instance Socket.IO memory & in-memory `GameService` | Enable `REDIS_URL` with `@socket.io/redis-adapter` for Socket.IO pub/sub across instances; move active game state from in-memory `Map` to Redis; offload media cleanup to a dedicated worker |
