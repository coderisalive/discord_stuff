# Watch Party Database Design — BIT-CHATHUB

## 1. Entity-Relationship Diagram

```mermaid
erDiagram
    USERS ||--o{ MOVIES : "owns"
    USERS ||--o{ MOVIE_ROOMS : "hosts"
    MOVIES ||--o{ MOVIE_ROOMS : "bound to"
    MOVIE_ROOMS ||--o{ MOVIE_PARTICIPANTS : "tracks"
    MOVIE_ROOMS ||--|| PLAYBACK_STATE : "authoritative snapshot"

    MOVIES {
        string movieId PK
        string ownerId FK
        string originalFileName
        number fileSize
        string mimeType
        string containerFormat
        number duration
        string resolution
        number width
        number height
        string videoCodec
        string audioCodec
        string sha256
        string storageReference
        number uploadedAt
        number expiresAt
    }

    MOVIE_ROOMS {
        string roomId PK
        string roomCode "Unique WP-XXXXXX"
        string hostId FK
        string movieId FK
        string title
        string status
        array participants
        number maxParticipants
        number createdAt
        number updatedAt
        number expiresAt
    }

    MOVIE_PARTICIPANTS {
        string userId PK
        string roomId FK
        string name
        string avatar
        string downloadStatus
        number downloadProgress
        boolean verified
        boolean ready
        boolean connected
        number joinedAt
        number updatedAt
    }

    PLAYBACK_STATE {
        string roomId PK
        string hostId
        number currentPosition
        boolean isPlaying
        number playbackRate
        number lastStateUpdateAt
        number sequenceNumber
        string lastProcessedEvent
        string lastEventId
        number updatedAt
    }
```

## 2. Firestore Persistence vs. In-Memory Real-Time State

To avoid excessive Firestore writes during playback:
- **Movies (`movies/{movieId}`)**: Persisted once upload completes and FFprobe/SHA-256 verification succeeds; never stores binary bytes in Firestore.
- **Movie Rooms (`movieRooms/{roomId}`)**: Persisted on room creation, state transitions (`AVAILABLE`, `READY`, `PLAYING`, `PAUSED`, `ENDED`, `CLOSED`), and participant join/leave.
- **Participants (`movieRooms/{roomId}/participants/{userId}`)**: Persisted on join/leave, download verification, and `ready` toggle. **Throttled progress** updates (`downloadProgress`) are broadcast in real time via Socket.IO without writing every 1% increment to Firestore.
- **Playback State**: Kept authoritative in server memory (`watchPartyPlaybackService`) for sub-second play/pause/seek/heartbeat ticks, and checkpointed into `movieRooms/{roomId}.playbackState` only on meaningful state transitions (`play`, `pause`, `seek`, `ended`, `closed`)—reducing Firestore write volume by >99%.
