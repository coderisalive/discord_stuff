# Technical Debt Register — BIT-CHATHUB

This register catalogs concrete technical debt items identified during Phase 1, categorized by risk and impact.

| ID | Category | Description | Location | Severity |
|---|---|---|---|---|
| TD-01 | Security | Mock auth fallback in `firebaseAdmin.js` silently authenticates invalid/unconfigured environments as `mock-uid` | `backend/src/config/firebaseAdmin.js` | Critical |
| TD-02 | Security | Socket.IO accepts unauthenticated connections and trusts client-supplied `senderUid`, `from`, `playerId` | `backend/index.js`, `callHandler.js` | Critical |
| TD-03 | Security | Missing authorization checks on message history, message deletion, group members, and group invites | `backend/index.js`, `groupController.js` | Critical |
| TD-04 | Security | Firestore rules allow any authenticated user to overwrite `/groups/{groupId}/e2ee_keys/{uid}` and read/write `/files/{fileId}` | `firestore.rules` | Critical |
| TD-05 | Correctness | `decryptMessage` called with 3 args instead of `(encryptedData, sharedKey)` object | `frontend/src/components/ChatWindow.jsx` | Critical |
| TD-06 | Correctness | Group chat history is not decrypted on load | `frontend/src/components/ChatWindow.jsx` | Critical |
| TD-07 | Correctness | `Sidebar.jsx` listens on undefined `window.socket` instead of `useAuth()`/`useSocket()` | `frontend/src/components/Sidebar.jsx` | High |
| TD-08 | Correctness | `AuthContext` calls missing endpoints `DELETE /api/groups/:groupId/messages` and `DELETE /api/groups/:groupId/messages/:messageId/:type` | `frontend/src/context/AuthContext.jsx` | High |
| TD-09 | Correctness | `uploadController.js` ignores `skipTrack=true`, causing profile avatars to expire after 48h | `backend/src/controllers/uploadController.js` | High |
| TD-10 | Security | Hardcoded `GIPHY_API_KEY` in `frontend/src/config/stickers.js` and hardcoded RTDB URLs | `frontend/src/config/stickers.js`, `firebaseConfig.js`, `firebaseAdmin.js` | High |
| TD-11 | Security | Unbounded `multer` upload with no size limit or MIME type validation | `backend/src/controllers/uploadController.js` | High |
| TD-12 | Security | `POST /api/auth/resolve-identifier` exposes emails without authentication or rate limit | `backend/src/routes/authRoutes.js` | High |
| TD-13 | Security | IndexedDB key stored under fixed `'current-identity'` key, causing multi-account overwrite | `frontend/src/utils/crypto.js` | High |
| TD-14 | Correctness | View-once `useEffect` burns messages prematurely whenever `messages` array updates | `frontend/src/components/ChatWindow.jsx` | High |
| TD-15 | Correctness | `useWebRTC` sends `socket.id` as `from` while `CallingContext` expects `uid`; stale `localStream` closure | `frontend/src/calling/*` | High |
| TD-16 | Architecture | 480-line `backend/index.js` mixes HTTP, Socket.IO, Firestore queries, and cron initialization | `backend/index.js` | High |
| TD-17 | Architecture | 1,046-line `ChatWindow.jsx`, 567-line `Sidebar.jsx`, 585-line `AuthContext.jsx` | `frontend/src/` | High |
| TD-18 | Performance | N+1 Firestore reads in `getContacts` and `getGroupMembers`; unbounded message history queries | `authController.js`, `groupController.js`, `backend/index.js` | Medium |
| TD-19 | Reliability | Unbounded in-memory `Map` in `gameService.js` with no TTL/cleanup or input bounds validation | `backend/src/services/gameService.js` | Medium |
| TD-20 | Correctness | `StickerPicker.jsx` search debounce never cancels prior timers | `frontend/src/components/StickerPicker.jsx` | Medium |
| TD-21 | Hygiene | Dead/accidental files (`.gitignore:wq`, `fix_user_id.js` hardcoded email, `AuthContext.sendMessage` stub) | Root, `backend/`, `frontend/` | Low |
| TD-22 | Quality | Zero automated tests, no Prettier, no CI/CD, no Docker, outdated/inaccurate docs | Repo-wide | High |
