# Architecture Review — BIT-CHATHUB

This review evaluates the current architecture of BIT-CHATHUB against SOLID, DRY, KISS, YAGNI, Separation of Concerns, Clean/Layered Architecture, and real-time distributed systems principles.

---

## 1. Current Architecture Assessment

### Backend (`backend/`)
- **Actual Pattern**: Scripted Express + Socket.IO monolith with partial MVC folders (`routes/`, `controllers/`, `services/`, `jobs/`, `socket/`), undermined by a 480-line `backend/index.js` God Entry Point.
- **Layer Violations**:
  - `backend/index.js` directly imports `firestore` and `admin`, defines REST endpoints inline (L396-464), contains business logic for private messaging, group messaging, read receipts, view-once burning, contact updates, and game persistence.
  - Controllers (`authController.js`, `groupController.js`, `uploadController.js`) directly construct Firestore queries, perform cross-service side effects (ImageKit deletion), and format HTTP responses without a repository or service boundary.
  - `authController.js` violates Single Responsibility Principle by combining authentication sync, chat ID generation, user search, profile management, contact CRUD, password reset, and identifier resolution.
- **SOLID Violations**:
  - **SRP**: `backend/index.js`, `authController.js`.
  - **DIP**: Controllers and socket handlers depend directly on concrete Firebase Admin SDK and ImageKit SDK singletons (`require('../config/firebaseAdmin')`), making unit testing without live cloud credentials impossible.
  - **OCP**: Message routing (`send_message`, `send_group_message`) and game handlers (`make_move`, `make_guess`) hardcode branching rather than delegating to cohesive domain services.

### Frontend (`frontend/`)
- **Actual Pattern**: Context-heavy SPA where `AuthContext.jsx` (585 lines) acts as an all-knowing service locator + API client + crypto engine + socket manager, and `ChatWindow.jsx` (1,046 lines) acts as a monolithic UI + business logic God Component.
- **Violations**:
  - **SRP & Separation of Concerns**: `ChatWindow.jsx` manages message fetching, E2EE encryption/decryption, Socket.IO event listeners, MediaRecorder audio capture, direct `fetch()` file uploads, EmojiMart/Giphy pickers, View-Once burn-on-exit, mini-game modals, and message rendering.
  - **DRY**: `getChatId` is duplicated in `backend/index.js` (twice!), `AuthContext.jsx`, and referenced across components. `generateChatId` is duplicated in `authController.js` and `generateLegacyIds.js`. HTTP header construction (`await auth.currentUser.getIdToken()`) is repeated ~15 times across `AuthContext.jsx` and `ChatWindow.jsx`.
  - **Leaky Abstractions**: `ChatWindow.jsx` bypasses `AuthContext` and calls `fetch()` directly with `auth.currentUser.getIdToken()` for uploads; `Sidebar.jsx` reaches directly into `firestore` `onSnapshot` AND `window.socket` while also calling REST APIs.

---

## 2. Target Architecture (Modular Monolith + Layered Clean Architecture)

Rather than over-engineering microservices, BIT-CHATHUB fits a **Modular Monolith** with explicit layer boundaries and dependency injection:

### Backend Layers (`backend/src/`)
1. **Presentation / Transport Layer**
   - `http/routes/v1/*`, `http/controllers/*`, `http/middleware/*` (auth, validation, rate limiting, error handler, response envelope)
   - `realtime/socketServer.js`, `realtime/middleware/socketAuth.js`, `realtime/handlers/*` (chat, group, presence, call, game)
2. **Application / Service Layer** (`services/*`)
   - `authService.js`, `userService.js`, `contactService.js`, `chatService.js`, `groupService.js`, `uploadService.js`, `gameService.js`
   - Pure orchestration of use cases, authorization checks, idempotency, and transactions.
3. **Domain Layer** (`domain/*`)
   - Pure functions and domain invariants: `chatId`, `chatIdGenerator`, `errors` (`AppError` hierarchy), `validators`, `gameEngine`. Zero Express/Firebase imports.
4. **Infrastructure Layer** (`infrastructure/*`, `repositories/*`, `jobs/*`)
   - `repositories/*` (`userRepository.js`, `chatRepository.js`, `groupRepository.js`, `uploadRepository.js`, `gameRepository.js`): encapsulate Firestore access & batch/transaction operations.
   - `infrastructure/firebase/*`, `infrastructure/media/imagekitStorage.js`, `infrastructure/logging/logger.js`, `config/env.js`.
   - `jobs/cleanupJob.js`: scheduled expired media cleanup.

### Frontend Layers (`frontend/src/`)
1. **Infrastructure / Services Layer** (`services/*`)
   - `apiClient.js`: centralized Axios/fetch wrapper injecting Firebase ID tokens and normalizing errors.
   - `authApi.js`, `userApi.js`, `chatApi.js`, `groupApi.js`, `uploadApi.js`, `giphyApi.js`.
   - `socketClient.js`: managed Socket.IO connection with auth token handshake and reconnection hooks.
   - `crypto/*`: modular Web Crypto + per-UID IndexedDB keystore + HKDF key derivation + backup/recovery.
2. **Application Hooks & Contexts** (`context/*`, `hooks/*`)
   - `AuthContext.jsx`: focused strictly on Firebase auth state, user profile sync, and E2EE recovery status.
   - `SocketContext.jsx`: manages authenticated socket connection, online status, and reconnect synchronization.
   - `CallingContext.jsx`: WebRTC call lifecycle with stable refs to prevent stale track closures.
   - Custom hooks: `useChatMessages.js`, `useVoiceRecorder.js`, `useChatsList.js`, `useViewOnceBurn.js`.
3. **Presentation Layer** (`components/*`)
   - Split `ChatWindow.jsx` into focused, cohesive components: `ChatHeader.jsx`, `MessageList.jsx`, `MessageBubble.jsx`, `MessageInput.jsx`, `ViewOnceModal.jsx`, `GameOverlayModal.jsx`.
   - Split `Sidebar.jsx` into `SidebarHeader.jsx`, `ChatList.jsx`, `ProfileDrawer.jsx`, `NewChatDrawer.jsx`.
   - Add `ErrorBoundary.jsx` and accessible loading/error states.

---

## 3. Real-Time & E2EE Design Guarantees

- **Delivery Guarantee**: **At-least-once delivery with idempotent persistence** via client-generated `clientMessageId` (stored/checked per chat) so socket retries or reconnects do not create duplicate Firestore records. We explicitly do *not* claim exactly-once delivery across network partitions without distributed consensus.
- **Source of Truth**: Firestore persists every message before relay acknowledgment; Socket.IO handles real-time fan-out, typing, presence, WebRTC signaling, and game turns.
- **Horizontal Scaling**: Socket.IO rooms (`user:{uid}`, `chat:{chatId}`, `group:{groupId}`, `game:{gameId}`) and optional `@socket.io/redis-adapter` configuration via `REDIS_URL` allow scaling beyond a single Node instance when needed, with game state persisted/evictable cleanly.
- **Security**: Every socket connection is authenticated via Firebase ID token in `socket.handshake.auth.token`, and `socket.data.uid` is used as the authoritative sender identity on every event—never trusting client-supplied `senderUid` or `from`.
