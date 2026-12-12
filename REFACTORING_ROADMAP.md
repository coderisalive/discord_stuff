# Refactoring Roadmap — BIT-CHATHUB

This roadmap outlines the phased transformation of **BIT-CHATHUB** from its current prototype state into a layered, secure, tested, production-grade modular monolith.

---

## Phase 1: Codebase Audit & Baseline (Completed)
- Inspect all backend, frontend, Firestore security rules, and configuration files.
- Produce `SYSTEM_AUDIT.md`, `ARCHITECTURE_REVIEW.md`, `TECHNICAL_DEBT.md`, and `REFACTORING_ROADMAP.md`.

## Phase 2: Backend Layered Architecture & Domain Core
- Introduce `backend/src/config/env.js` (strict config validation, remove mock auth bypass & hardcoded URLs).
- Introduce `backend/src/infrastructure/logger.js` (structured JSON logging with sensitive-field redaction).
- Introduce `backend/src/domain/` (`errors.js`, `chatId.js`, `validators.js`, `gameEngine.js`).
- Introduce `backend/src/repositories/` (`userRepository.js`, `chatRepository.js`, `groupRepository.js`, `uploadRepository.js`, `gameRepository.js`) using Firestore batching/transactions and eliminating N+1 queries.
- Introduce `backend/src/services/` (`authService.js`, `userService.js`, `contactService.js`, `chatService.js`, `groupService.js`, `uploadService.js`, `gameService.js`).

## Phase 3: REST API Hardening, Versioning & Security
- Add `/api/v1` versioned routes (while preserving `/api/*` compatibility aliases with deprecation headers where helpful for smooth transition).
- Implement centralized error-handling middleware, consistent `{ success, data, error, meta }` response helpers, `helmet`, strict CORS configuration, `express-rate-limit` (auth/upload/general), and request validation.
- Enforce strict authorization on all chat/group/message endpoints.
- Implement missing group message clear/delete endpoints and pagination (`limit`, `before` cursor) on message history.
- Harden upload pipeline (5 MB limit, strict image/audio MIME allowlist, honor `skipTrack` for avatars, align Firestore collection naming).
- Add `/health` and `/ready` endpoints plus graceful `SIGTERM`/`SIGINT` shutdown.

## Phase 4: Real-Time Socket.IO & WebRTC Signaling Hardening
- Extract all Socket.IO logic out of `index.js` into `backend/src/realtime/` (`socketServer.js`, `socketAuth.js`, `chatHandler.js`, `groupHandler.js`, `presenceHandler.js`, `callHandler.js`, `gameHandler.js`).
- Authenticate every socket handshake via Firebase ID token; derive sender identity strictly from `socket.data.uid`.
- Validate all socket payloads, enforce chat/group membership, support `clientMessageId` idempotency for duplicate prevention, and add optional Redis adapter wiring (`REDIS_URL`).
- Fix scoped room broadcasts (`groups_updated`, `profile_updated`) instead of global `io.emit`.

## Phase 5: Database Rules & Migration Hygiene
- Tighten `firestore.rules` (fix open `e2ee_keys` write rule, align `uploads` / `files` permissions, validate member access).
- Document Firestore schema, indexes (`firestore.indexes.json`), backup/recovery, and cleanup lifecycle.

## Phase 6: Frontend Clean Architecture, E2EE & Bug Fixes
- Fix E2EE bugs:
  - Per-UID IndexedDB private key storage (`identity:{uid}`) with backward migration from `'current-identity'`.
  - HKDF-SHA256 key derivation or versioned compatibility wrapper so existing encrypted data remains readable while new messages use hardened derivation, plus stack-safe base64 encoding/decoding.
  - Fix `decryptMessage` signature mismatches in message history and live socket handling for both 1:1 and group chats.
  - Clear in-memory key caches and disconnect socket on logout.
- Extract `frontend/src/services/` (`apiClient.js`, domain API modules, `socketService.js`, `cryptoService.js`).
- Refactor `AuthContext.jsx` into focused `AuthContext.jsx` + `SocketContext.jsx`.
- Fix `CallingContext.jsx` and `useWebRTC.js` (UID consistency, ref-backed `localStream`, configurable ICE/TURN servers).
- Decompose `ChatWindow.jsx` and `Sidebar.jsx` into modular hooks (`useChatMessages`, `useVoiceRecorder`, `useViewOnceBurn`, `useChatDirectory`) and focused components, fixing `window.socket`, View-Once burn timing, `StickerPicker` debounce, and `GIPHY_API_KEY` env config.
- Add `ErrorBoundary` and route/component lazy loading (`React.lazy` + `Suspense`).

## Phase 7: Automated Testing, Linting, Formatting & DevOps
- Install dependencies (`backend` & `frontend`) and add test frameworks (`vitest` / `supertest` / `@testing-library/react` / `socket.io-client` integration tests).
- Add unit, API integration, auth/authz, Socket.IO real-time/reconnection/idempotency, crypto E2EE, and React component tests.
- Add ESLint + Prettier configs, `.env.example` templates, `Dockerfile`s, `docker-compose.yml`, and GitHub Actions CI workflow.
- Remove dead files (`.gitignore:wq`, hardcoded `fix_user_id.js`).

## Phase 8: Comprehensive Documentation & Final Quality Gate
- Author/update all required architecture, system design, database, API, security, deployment, testing docs, and `DECISIONS/` ADRs with accurate Mermaid diagrams.
- Run full test suites, lint, production builds, and verify all quality gate checks.
