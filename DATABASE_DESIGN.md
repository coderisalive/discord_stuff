# Database Design — BIT-CHATHUB (Cloud Firestore)

## 1. Entity-Relationship Diagram

```mermaid
erDiagram
    USERS ||--o{ CONTACTS : "has subcollection"
    USERS ||--o{ USER_META : "has subcollection"
    USERS ||--o{ USER_GROUPS : "has subcollection"
    CHATS ||--o{ CHAT_MESSAGES : "contains"
    GROUPS ||--o{ GROUP_MESSAGES : "contains"
    GROUPS ||--o{ GROUP_E2EE_KEYS : "contains"
    USERS ||--o{ UPLOADS : "tracks ephemeral media"
    USERS ||--o{ GAMES : "plays"

    USERS {
        string uid PK
        string firebaseUID
        string name
        string email
        string chatId
        string avatar
        string avatarFileId
        string publicKey
        object encryptedPrivateKey
        string createdAt
    }

    CONTACTS {
        string contactUid PK
        string name
        string email
        string avatar
        string lastMessage
        number lastMessageTime
        number unread
    }

    USER_META {
        string chatOrGroupId PK
        number clearedAt
        object deletedMessages
    }

    CHATS {
        string chatId PK "uid1_uid2 canonical"
    }

    CHAT_MESSAGES {
        string messageId PK
        string senderId
        string clientMessageId
        string text
        string encryptedText
        string iv
        boolean isEncrypted
        string messageType
        number timestamp
        boolean seen
        boolean isViewOnce
        boolean isOpened
    }

    GROUPS {
        string groupId PK
        string name
        string avatar
        string createdBy
        number createdAt
        array members
    }

    GROUP_E2EE_KEYS {
        string memberUid PK
        string wrappedKey
        string iv
        string wrapperUid
        number createdAt
    }

    UPLOADS {
        string uploadId PK
        string fileId
        string fileUrl
        string uploaderUid
        string mimeType
        number sizeBytes
        number createdAt
    }
```

## 2. Indexing Strategy (`firestore.indexes.json`)

- `messages` (`COLLECTION` group):
  - `(senderId ASC, seen ASC)` — fast unread receipt updates (`markMessagesRead`).
  - `(timestamp DESC)` — cursor-paginated history queries (`orderBy('timestamp', 'desc').where('timestamp', '<', before).limit(limit)`).
- `uploads` (`COLLECTION` group):
  - `(createdAt ASC)` — hourly 48-hour expiration sweep (`cleanupJob`).

## 3. Consistency, Transactions & Data Lifecycle

- **Atomic Batches**:
  - Direct message persistence (`createMessageAndSyncContacts`) atomically writes the message document and updates both sender and recipient `contacts` summaries/unread counts in one Firestore batch.
  - Group creation (`createGroup`) atomically writes `groups/{groupId}`, each member's `users/{uid}/groups/{groupId}` summary, and `e2ee_keys/{uid}`.
- **Query Efficiency**:
  - `userRepository.findByUids()` uses `firestore.getAll(...)` to fetch contacts and group member profiles in a single batched RPC instead of N+1 sequential reads.
- **Data Lifecycle**:
  - Ephemeral chat images and voice notes are tracked in `uploads` and deleted after 48 hours from both ImageKit and Firestore by `cleanupJob.js`.
  - Profile avatars pass `skipTrack=true` and are stored under `/avatars/`, exempt from the 48-hour purge; replacing an avatar deletes the previous `avatarFileId`.
- **Backup & Recovery**:
  - Firestore scheduled exports (GCP Managed Export to Cloud Storage) should be configured per environment for disaster recovery.
