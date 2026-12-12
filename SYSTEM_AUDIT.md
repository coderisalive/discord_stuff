# System Audit — BIT-CHATHUB

This document records a complete, code-verified audit of the existing **BIT-CHATHUB** repository (`backend/`, `frontend/`, `firestore.rules`, and root documentation). Every finding below is verified directly against the source files rather than assumed from `architecture.md` or `README.md`.

---

## 1. Executive Summary

BIT-CHATHUB is a real-time chat application built with a React + Vite SPA (`frontend/`) and a Node.js + Express + Socket.IO backend (`backend/`) backed by Firebase Auth, Cloud Firestore, and ImageKit. While the feature set is rich (1:1 E2EE chat, group chat, media/voice notes, view-once messages, WebRTC voice/video calls, and mini-games), the codebase currently exhibits **critical security vulnerabilities, broken core E2EE paths, missing backend routes, high architectural coupling, and zero automated test coverage**.

---

## 2. Architecture vs. Documentation Discrepancies

| Area | Claimed in `architecture.md` / `README.md` | Actual Code Implementation |
|---|---|---|
| Identity Cryptography | `Ed25519` (`architecture.md` L75, L80) | `ECDH (P-256)` in `frontend/src/utils/crypto.js` L15 |
| Key Backup Field | `users/{uid}.encryptedBlob` (`architecture.md` L96) | `users/{uid}.encryptedPrivateKey` (`authController.js` L46, `AuthContext.jsx` L90) |
| IndexedDB Name | `bit-chat-keys` (`architecture.md` L83) | `bitchat-keys` (`frontend/src/utils/crypto.js` L6) |
| Media Storage | `ImageKit (or Cloudinary)` / `CLOUDINARY_URL` | Exclusively `imagekit` (`backend/src/config/imagekit.js`, `uploadController.js`) |
| Upload Tracking Collection | `/uploads` (`implemented_tasks.txt` L29) vs `files/{fileId}` (`firestore.rules` L54) | Backend writes/queries `uploads`, while `firestore.rules` secures `files` |
| Backend Modularity | Socket handlers in `socket/`, controllers in `controllers/` | Only `callHandler.js` is in `socket/`; all messaging, groups, receipts, profile relay, and game handlers live inline in `backend/index.js` |

---

## 3. Critical Bugs Discovered

1. **E2EE Decryption Argument Mismatch (Broken Private & Group Decryption)**
   - `frontend/src/utils/crypto.js` defines `decryptMessage(encryptedData, sharedKey)` expecting `{ ciphertext, iv }` as arg 1 and `CryptoKey` as arg 2.
   - `frontend/src/components/ChatWindow.jsx` (L105, L164) invokes `decryptMessage(m.encryptedText, m.iv, sharedKey)` (3 arguments). Every encrypted message fails decryption in `ChatWindow`.
2. **Group Message History Never Decrypted**
   - In `ChatWindow.jsx` (L87-L115), the `if (isGroup)` branch skips decryption completely and renders raw encrypted/null text.
3. **Broken Sidebar Real-Time Listeners (`window.socket`)**
   - `frontend/src/components/Sidebar.jsx` (L85-L99) binds `contacts_updated`, `groups_updated`, and `profile_updated` to `window.socket`, which is never assigned in `AuthContext.jsx`.
4. **Missing Backend Group Delete/Clear Endpoints**
   - `AuthContext.jsx` (L476, L490) calls `DELETE /api/groups/:groupId/messages` and `DELETE /api/groups/:groupId/messages/:messageId/:type`, neither of which exists in `backend/index.js` or `backend/src/routes/groupRoutes.js`.
5. **Profile Avatars Auto-Deleted After 48 Hours**
   - `AuthContext.jsx` (L260) uploads avatars to `/api/upload?skipTrack=true`, but `backend/src/controllers/uploadController.js` ignores `req.query.skipTrack` and tracks every upload in Firestore `uploads`, causing `cleanupJob.js` to delete profile avatars after 48 hours.
6. **View-Once Burn Race Condition**
   - `ChatWindow.jsx` (L397-L426) attaches a `useEffect` cleanup depending on `[chat, messages, ...]`. Every time `messages` updates, the cleanup runs and emits `mark_opened` while the user is still viewing the chat.
7. **Broken Debounce in `StickerPicker.jsx`**
   - `StickerPicker.jsx` (L32-L42) returns a `clearTimeout` cleanup function from an `onChange` handler instead of storing a ref, so every keystroke still triggers a Giphy API request.
8. **WebRTC Signaling Identity Mismatch**
   - `useWebRTC.js` (L91, L117, L137) sends `from: socket.id`, whereas `CallingContext.jsx` expects `data.from` to be a Firebase UID (`targetUid`).
9. **Inconsistent API Base URLs & Search Mismatch**
   - `AuthContext.jsx` `getMessages` uses `${SOCKET_URL}/api/messages/${chatId}` while other methods use `${API_URL}`.
   - `CreateGroupModal.jsx` and `AddMemberModal.jsx` prompt users for `"Email Address"` (`user@example.com`), while `/api/users/search` strictly queries `chatId` (`name@1234`).

---

## 4. Security Vulnerabilities (OWASP Top 10 & Crypto Review)

| Severity | Finding | Location |
|---|---|---|
| **Critical** | **Auth Bypass Fallback**: When Firebase Admin credentials fail/are absent, `verifyIdToken()` returns a hardcoded mock user `{ uid: 'mock-uid', isMock: true }`. | `backend/src/config/firebaseAdmin.js` L75-78 |
| **Critical** | **Unauthenticated Socket.IO Server**: Any client can connect, join any `uid`/`email`/`groupId`/`chatId` room, impersonate any `senderUid`, send/read messages, burn view-once messages, or manipulate games. | `backend/index.js` L64-391, `callHandler.js` |
| **Critical** | **Broken Object Level Authorization (BOLA/IDOR)**: `GET /api/messages/:chatId`, `DELETE /api/messages/:chatId`, `DELETE /api/messages/:chatId/:messageId/:type`, `GET /api/groups/:groupId/messages`, `GET /api/groups/:groupId/members`, `POST /api/groups/:groupId/members` do not verify chat participation or group membership/admin rights. | `backend/index.js` L396-458, `groupController.js` L82-167 |
| **Critical** | **Permissive Firestore Rules**: `/groups/{groupId}/e2ee_keys/{uid}` allows `allow write: if request.auth != null;` (any signed-in user can overwrite any member's wrapped key). `/files/{fileId}` allows any signed-in user read/write. | `firestore.rules` L45-56 |
| **High** | **Hardcoded Third-Party API Key**: `GIPHY_API_KEY` committed in plaintext in `frontend/src/config/stickers.js`. | `frontend/src/config/stickers.js` L1 |
| **High** | **Unrestricted File Uploads**: `multer` has no file size limit and no MIME/extension validation, risking DoS (OOM via `memoryStorage`) and arbitrary file hosting. | `backend/src/controllers/uploadController.js` L5-6 |
| **High** | **User Enumeration**: `POST /api/auth/resolve-identifier` is unauthenticated and returns raw email addresses for any `chatId`. | `backend/src/routes/authRoutes.js` L6, `authController.js` L281-309 |
| **High** | **Shared Browser Key Overwrite**: IndexedDB stores private keys under static key `'current-identity'`, so switching accounts in the same browser destroys the prior account's identity key. | `frontend/src/utils/crypto.js` L276 |
| **Medium** | **Global Socket Broadcast Leaks**: `io.emit('groups_updated')` and `io.emit('profile_updated', data)` broadcast to all connected clients globally instead of scoped rooms. | `backend/index.js` L231, L280 |
| **Medium** | **Missing Security Controls**: No rate limiting, no `helmet` security headers, no schema validation, no request body size limits beyond Express defaults, and hardcoded Firebase `databaseURL`. | `backend/index.js`, `firebaseAdmin.js`, `firebaseConfig.js` |
| **Medium** | **Cryptographic Hygiene**: ECDH shared secrets are imported directly as AES-GCM keys without HKDF domain separation; `btoa(String.fromCharCode(...bytes))` risks stack overflow; `logout()` leaves derived keys in React memory. | `frontend/src/utils/crypto.js`, `AuthContext.jsx` |

---

## 5. Performance, Scalability, and Reliability Risks

1. **N+1 Queries**: `getContacts` (`authController.js` L193-206) and `getGroupMembers` (`groupController.js` L95-106) perform one Firestore `users/{uid}.get()` per contact/member.
2. **Unbounded History Queries**: `GET /api/messages/:chatId` and `GET /api/groups/:groupId/messages` fetch the entire message collection (`orderBy('timestamp', 'asc').get()`) with no pagination/cursor limit, then filter locally cleared/deleted messages in Node memory.
3. **In-Memory Game State Leak**: `gameService.js` stores all games in an unbounded `Map` with no eviction or TTL, breaking horizontal scaling and leaking memory.
4. **No Graceful Shutdown or Health Checks**: `backend/index.js` has no `/health` readiness/liveness endpoint and does not close HTTP/Socket/cron handles on `SIGTERM`/`SIGINT`.
5. **No Automated Tests or CI**: Zero unit, integration, API, Socket, crypto, or component tests exist across the entire repo.
