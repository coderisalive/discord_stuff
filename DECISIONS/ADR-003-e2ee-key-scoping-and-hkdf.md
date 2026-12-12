# ADR-003: Per-UID Scoped Identity Keys & HKDF-SHA256 E2EE Key Derivation

- **Status**: Accepted
- **Context**: `crypto.js` stored the user's private key in IndexedDB under a static `'current-identity'` key (causing multi-account overwrites on shared browsers), derived AES-GCM keys directly from ECDH without domain separation, and `ChatWindow.jsx` called `decryptMessage` with 3 arguments instead of the `{ ciphertext, iv }` object expected by `crypto.js`.
- **Decision**:
  1. Scope IndexedDB keys by `identity:{uid}` with automatic fallback migration from `'current-identity'`.
  2. Derive symmetric keys via `ECDH (P-256)` -> `HKDF-SHA256` (`bitchat-e2ee-v2-aes-gcm`), keeping legacy direct-ECDH derivation as a read-only fallback for decrypting older messages.
  3. Support both `{ ciphertext, iv }` and `(ciphertext, iv, key)` signatures in `decryptMessage` and fix `useChatMessages.js` to decrypt both 1:1 and group chats consistently.
- **Alternatives Considered**: Migrating immediately to Signal Double Ratchet (`libsignal`). Deferred due to multi-device recovery UX compatibility with existing PBKDF2 backups.
- **Trade-offs**: Static ECDH lacks per-message forward secrecy; documented transparently in `SECURITY.md` as a future enhancement.
