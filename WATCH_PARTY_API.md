# Watch Party & Screen Sharing REST API (`/api/v1/watch-party`)

All endpoints require `Authorization: Bearer <Firebase ID Token>` unless using an expiring signed download token on the stream route.

## 1. Movie Upload (Chunked & Resumable)

- **`POST /api/v1/watch-party/uploads/init`**
  - Body: `{ roomId, fileName, fileSize, mimeType, chunkSize?, sha256Hint? }`
  - Validates room membership (host only), allowed MIME/extension (`.mp4`, `.webm`, `.mkv`, `.mov`), and `fileSize <= MOVIE_MAX_BYTES`.
  - Returns: `{ uploadId, movieId, chunkSize, totalChunks }`.

- **`PUT /api/v1/watch-party/uploads/:uploadId/chunks/:chunkIndex`**
  - Content-Type: `multipart/form-data` (`chunk`) or `application/octet-stream`
  - Validates chunk index bounds, chunk size, and ownership (`uploaderUid === req.user.uid`).
  - Returns: `{ uploadId, chunkIndex, receivedBytes }`.

- **`GET /api/v1/watch-party/uploads/:uploadId/status`**
  - Returns: `{ uploadId, movieId, totalChunks, uploadedChunks: number[], status }` for resumable uploads.

- **`POST /api/v1/watch-party/uploads/:uploadId/complete`**
  - Verifies all chunks present, streams assembly to final storage, verifies binary file magic-byte signature (`MP4/MOV` or `WebM/MKV`), computes authoritative `sha256`, extracts metadata via `ffprobe` (with safe fallback), persists `movies/{movieId}`, and binds movie to `roomId` (`AVAILABLE`).
  - Returns: `{ movie, room }`.

- **`DELETE /api/v1/watch-party/uploads/:uploadId`**
  - Cancels and purges temporary chunks.

## 2. Movie Download & Streaming

- **`POST /api/v1/watch-party/rooms/:roomId/download-token`**
  - Verifies room membership; issues short-lived HMAC-SHA256 signed download token (`exp` = 15 minutes).
  - Returns: `{ token, expiresAt, streamUrl, movie }`.

- **`GET /api/v1/watch-party/movies/:movieId/stream`**
  - Authorizes via `?token=<hmacToken>` OR `Authorization: Bearer <idToken>` + room membership check.
  - Supports HTTP `Range: bytes=<start>-<end>` (`206 Partial Content`, `Accept-Ranges: bytes`) for pause/resume and chunked streaming.

## 3. Room Management

- **`POST /api/v1/watch-party/rooms`** — Create room (`{ title?, maxParticipants? }`).
- **`GET /api/v1/watch-party/rooms/:roomId`** — Get room metadata, movie info, and participants (member only).
- **`POST /api/v1/watch-party/rooms/join`** — Join by `{ roomId }` or `{ roomCode }`.
- **`POST /api/v1/watch-party/rooms/:roomId/leave`** — Leave room (member only).
- **`DELETE /api/v1/watch-party/rooms/:roomId`** — Close room and delete temporary/room movie media (host only).
