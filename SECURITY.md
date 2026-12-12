# Security Architecture — BIT-CHATHUB

## 1. End-to-End Encryption (E2EE) Flow

```mermaid
sequenceDiagram
    participant Alice as Alice Browser (Web Crypto)
    participant DB as Cloud Firestore
    participant Bob as Bob Browser (Web Crypto)

    Note over Alice: Signup: Generate ECDH P-256 keypair<br/>Store private key in IndexedDB ("identity:{uid}")<br/>Backup private key via PBKDF2-SHA256 (100k) + AES-GCM
    Alice->>DB: Upload publicKey + encryptedPrivateKey blob
    Bob->>DB: Upload publicKey + encryptedPrivateKey blob
    Alice->>DB: Fetch Bob publicKey (SPKI)
    Alice->>Alice: ECDH deriveBits -> HKDF-SHA256 -> AES-GCM-256 Key
    Alice->>Alice: Generate random 96-bit IV & AES-GCM encrypt plaintext
    Alice->>DB: Relay { encryptedText, iv } via Backend
    Bob->>DB: Fetch encrypted payload + Alice publicKey
    Bob->>Bob: ECDH + HKDF-SHA256 -> AES-GCM decrypt
```

### Cryptographic Design Notes
- **Identity Key Storage**: Private keys are stored in browser IndexedDB (`bitchat-keys`) scoped by Firebase UID (`identity:{uid}`), preventing cross-account overwrites on shared browsers.
- **Key Derivation**: Shared symmetric keys are derived from `ECDH (P-256)` shared bits using `HKDF-SHA256` with explicit domain separation (`bitchat-e2ee-v2-aes-gcm`), with automatic fallback to legacy direct-ECDH derivation when decrypting historical messages.
- **Key Backup**: Private keys exported in PKCS#8 are encrypted client-side with a key derived via `PBKDF2-SHA256` (100,000 iterations, random 128-bit salt, random 96-bit IV) before upload. Plaintext private keys never leave the browser.
- **Limitations & Future Work**: Current ECDH uses static long-term identity keys (no Double Ratchet forward secrecy yet), and media attachments (`imageUrl`, `audioUrl`) are stored server-side on ImageKit rather than client-encrypted blobs.

## 2. Authentication & Authorization Controls
- **No Mock Auth Bypass**: `firebaseAdmin.js` never returns mock identities; unconfigured Firebase Admin returns `503 SERVICE_UNAVAILABLE`, and missing/invalid tokens return `401 UNAUTHORIZED`.
- **Socket.IO Authentication**: `socketAuth.js` verifies Firebase ID tokens during handshake and binds `socket.data.user.uid`. Client-supplied `senderUid`, `from`, and `playerId` fields are ignored/overwritten server-side.
- **Object-Level Authorization (BOLA Prevention)**:
  - Direct chats verify `isDirectChatParticipant(chatId, uid)`.
  - Global message deletion verifies `existing.senderId === uid`.
  - Group routes & sockets verify `group.members.includes(uid)`.
  - `firestore.rules` restricts `e2ee_keys/{uid}` writes to verified group members setting `wrapperUid == request.auth.uid`, and blocks client access to `uploads` and `games` writes.

## 3. OWASP Top 10 Mitigations
- **Security Headers & CORS**: `helmet()` enabled, `x-powered-by` disabled, explicit CORS origin allowlist.
- **Rate Limiting**: `express-rate-limit` applied globally, with stricter limits on `/auth/resolve-identifier`, `/auth/change-password`, and `/upload`.
- **Input Validation**: All REST bodies/params/queries and Socket.IO payloads validated via Zod schemas; Express JSON payload capped at `1mb`.
- **Upload Hardening**: Multer enforces `UPLOAD_MAX_BYTES` (5 MB default) and strict image/audio MIME allowlists.
- **Secrets Management**: Zero hardcoded API keys (`GIPHY_API_KEY` moved to `VITE_GIPHY_API_KEY`; Firebase RTDB URL moved to env); structured logger redacts tokens, passwords, and key blobs.
