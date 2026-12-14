# Security Review — Watch Party & Live Screen Sharing

## 1. File Upload & Storage Security
- **Never trust extension or MIME alone**: `videoSignature.js` inspects actual file header bytes (ISOBMFF `ftyp` box for MP4/MOV; EBML `0x1A 0x45 0xDF 0xA3` header for WebM/MKV) on chunk `0` and again on the assembled file before finalizing. Executables, HTML, scripts, and disguised files are rejected and purged.
- **Path traversal protection**: All storage operations use server-generated UUIDs (`uploadId`, `movieId`) and `resolveSafePath(rootDir, relativePath)` asserting `resolved.startsWith(rootDir + path.sep)`. Client `fileName` is sanitized for display metadata only and never used in filesystem paths.
- **Size & rate limits**: Enforced per chunk (`<= 10 MB`), per file (`MOVIE_MAX_BYTES`, default `2 GB`), and via Express rate limiters.
- **No server path disclosure**: API responses return logical `movieId` and `streamUrl` routes, never internal filesystem paths (`storageReference` is stripped from client DTOs).

## 2. Download Access Control
- **Room-scoped authorization**: Users can only request a download token for rooms where they are verified participants.
- **Expiring HMAC-SHA256 tokens**: Download tokens embed `{ roomId, movieId, uid, exp }` signed with `MOVIE_DOWNLOAD_SECRET` (auto-generated ephemeral 256-bit secret in dev if unset, required/configurable in production) and verified with `crypto.timingSafeEqual`.
- **Integrity verification**: Every downloaded file is hashed client-side with SHA-256 and compared to the server's `movie.sha256` before playback is permitted.

## 3. Real-Time Signaling & Room Security
- **Authenticated identities**: Both `movie:*` and `screen:*` handlers derive identity solely from `socket.data.user.uid` (verified Firebase ID token).
- **Role enforcement**: Only `hostId` can trigger `movie:play`, `movie:pause`, `movie:seek`, `movie:rate`, `movie:ended`, or `movie:upload:complete`. Non-members are rejected on all room actions.
- **TURN credential hygiene**: TURN URLs/credentials are injected exclusively via environment variables (`VITE_ICE_SERVERS` / `VITE_TURN_*`), never hardcoded in source control.
- **Content policy**: Only user-selected local files or live browser captures are supported; no DRM circumvention mechanisms exist.
