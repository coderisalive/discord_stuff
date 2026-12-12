# Testing Strategy — BIT-CHATHUB

## 1. Test Pyramid & Scope

### Backend (`backend/tests/`, Vitest + Supertest + Socket.IO Client)
- **Unit Tests (`tests/unit/`)**:
  - `chatId.test.js`: Canonical direct chat ID ordering, self-chat rejection, participant authorization helpers, unique Chat ID collision retries.
  - `gameEngine.test.js`: Tic-Tac-Toe turn/bounds/win/draw rules, Number Guess range validation and secret target redaction until completion.
  - `uploadAndEnv.test.js`: MIME allowlist enforcement, 5 MB file size limit, `skipTrack` behavior for avatars vs. ephemeral media, hourly cleanup 404 resilience, env validation, and log redaction.
- **Integration Tests (`tests/integration/`)**:
  - `api.test.js`: Health probes, `401` unauthenticated rejection, BOLA/IDOR `403` enforcement on direct chats/groups/deletes, group message clear & delete endpoints, cursor pagination (`limit`, `before`, `nextCursor`).
  - `socket.test.js`: Real Socket.IO handshake auth rejection, server-verified sender identity enforcement (spoof prevention), `clientMessageId` idempotency preventing duplicate persistence on retry, and group room membership enforcement.

### Frontend (`frontend/src/test/`, Vitest + React Testing Library + JSDOM)
- `crypto.test.js`: Stack-safe base64 encoding for large buffers, AES-GCM encrypt/decrypt round-trips (both payload signatures), invalid key rejection.
- `components.test.jsx`: `ChatHeader`, `MessageBubble` authorization-conditional delete actions, and `ErrorBoundary` crash containment.
- `hooks.test.jsx`: `useViewOnceBurn` verifying `messages` state updates do not prematurely burn view-once messages while unmount/exit does; `apiClient` envelope unwrapping and `ApiError` normalization.

## 2. Running Tests & Quality Checks

```bash
# Backend
cd backend
npm run lint
npm test

# Frontend
cd frontend
npm run lint
npm test
npm run build
```

All tests use isolated in-memory test doubles / JSDOM environments so CI runs deterministically without external Firebase or ImageKit network calls.
