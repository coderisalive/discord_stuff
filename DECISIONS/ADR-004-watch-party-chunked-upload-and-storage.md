# ADR-004: Chunked Resumable Movie Upload & Pluggable Storage Port

- **Status**: Accepted
- **Context**: Movie files are far larger than chat media (hundreds of MB to GBs). Single-request memory uploads (`multer.memoryStorage()`) would cause OOM crashes, fail on transient network drops, and could not fit into Firestore or ImageKit's small-file pipeline.
- **Decision**: Implement a chunked resumable upload protocol (`init`, `PUT chunk`, `status`, `complete`) backed by a `MovieStorage` port (`backend/src/infrastructure/movieStorage.js`) writing incrementally to disk (or object storage in production) and computing SHA-256 via Node streams.
- **Alternatives Considered**: Direct WebRTC DataChannel file transfer from host browser to guest browser. Rejected because host tab disconnects/browser memory limits break large transfers and prevent resuming if host temporarily refreshes.
- **Trade-offs**: Requires backend/object storage space during active rooms and periodic expiration cleanup (`cleanupExpiredMovies`), mitigated by strict size caps, room expiration TTLs, and cleanup on room close.
