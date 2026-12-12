# Low-Level Design (LLD) — BIT-CHATHUB

## 1. Component Architecture

```mermaid
flowchart LR
    subgraph Frontend["Frontend (frontend/src)"]
        UI["Components (ChatWindow, Sidebar, Calling, Modals)"]
        Hooks["Hooks (useChatMessages, useVoiceRecorder, useViewOnceBurn, useChatsList)"]
        Ctx["Contexts (AuthContext, SocketContext, CallingContext)"]
        Svc["Services (apiClient, api, cryptoService)"]
        Crypto["Web Crypto + IndexedDB (utils/crypto.js)"]
        UI --> Hooks
        UI --> Ctx
        Hooks --> Svc
        Ctx --> Svc
        Svc --> Crypto
    end

    subgraph Backend["Backend (backend/src)"]
        HTTP["HTTP Layer (routes, controllers, middleware)"]
        RT["Realtime Layer (socketServer, socketAuth, handlers)"]
        AppSvc["Application Services (auth, user, chat, group, upload, game)"]
        Dom["Domain (chatId, validators, gameEngine, errors, messagePreview)"]
        Repo["Repositories (user, chat, group, upload, game)"]
        Infra["Infrastructure (firebaseAdmin, imagekitStorage, logger)"]
        HTTP --> AppSvc
        RT --> AppSvc
        AppSvc --> Dom
        AppSvc --> Repo
        Repo --> Infra
    end
```

## 2. Backend Module Responsibilities

### Domain (`backend/src/domain/`)
- `errors.js`: Typed `AppError` hierarchy (`ValidationError`, `UnauthorizedError`, `ForbiddenError`, `NotFoundError`, `ConflictError`, `TooManyRequestsError`, `ServiceUnavailableError`).
- `chatId.js`: Canonical `buildDirectChatId(uidA, uidB)`, `isDirectChatParticipant(chatId, uid)`, `generateUniqueChatId()`.
- `gameEngine.js`: Pure Tic-Tac-Toe & Number Guess state transitions, integer bounds validation, and `sanitizeGameForBroadcast()` (redacts `targetNumber` until game completes).
- `validators.js`: Zod schemas for all REST bodies/queries/params and Socket.IO payloads.
- `messagePreview.js`: Shared preview formatter for encrypted/media/sticker/GIF messages.

### Repositories (`backend/src/repositories/`)
- `userRepository.js`: User profile CRUD, batched `findByUids` via `firestore.getAll(...)`, contact CRUD, and per-user chat `meta` (`clearedAt`, `deletedMessages`).
- `chatRepository.js`: Idempotency lookup (`findMessageByClientId`), atomic message creation + contact unread increment (`createMessageAndSyncContacts`), cursor-paginated `listMessages`, read receipts, and view-once burn updates.
- `groupRepository.js`: Atomic group creation + member summaries + `e2ee_keys`, membership additions, group message persistence, and paginated history.
- `uploadRepository.js` & `gameRepository.js`: Upload TTL tracking (`uploads`) and finished game persistence (`games`).

### Services (`backend/src/services/`)
- `authService.js`, `userService.js`, `chatService.js`, `groupService.js`, `uploadService.js`, `gameService.js`.
- Enforces every authorization check (chat participation, group membership, sender-only global deletion, non-sender view-once burn, MIME/size rules, `skipTrack` flag for avatars).

## 3. Frontend Module Responsibilities

- `services/apiClient.js` & `services/api.js`: Centralized Axios client injecting Firebase ID tokens automatically, unwrapping `{ success, data, meta }` envelopes, and normalizing `ApiError`.
- `services/cryptoService.js` & `utils/crypto.js`: Per-UID IndexedDB storage (`identity:{uid}`), HKDF-SHA256 derived AES-GCM keys with legacy fallback, stack-safe base64 conversion, and group key wrapping/unwrapping.
- `context/SocketContext.jsx`: Authenticated Socket.IO lifecycle with `auth: { token }`, token refresh on `reconnect_attempt`, and `presence_update` state.
- `context/AuthContext.jsx`: Firebase session sync, identity backup/recovery status, key cache clearing on logout, and domain API wrappers.
- `hooks/useChatMessages.js`: Unified 1:1 and group history loading (with pagination), E2EE encryption/decryption, deduplication by `id` and `clientMessageId`, and Socket.IO event listeners.
- `hooks/useViewOnceBurn.js`: Uses `messagesRef` so incoming messages do not trigger effect cleanup; burns seen view-once items only on chat exit or `visibilityState === 'hidden'`.
