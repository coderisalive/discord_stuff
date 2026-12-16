# Database Design & Safe User Migration

## 1. Schema Summary

```mermaid
erDiagram
    USERS ||--o| USER_SEARCH_INDEXES : projects
    USERS ||--|| CHAT_ID_RESERVATIONS : holds
    USERS ||--o{ HISTORICAL_CHAT_IDS : retires
    USERS ||--o{ MESSAGE_REQUESTS : sends_or_receives
    USERS ||--o{ BLOCKED_USERS : blocks
    USERS ||--o{ CONTACTS : lists

    USERS {
      string uid PK
      string fullName
      string name
      string email
      string normalizedEmail
      string mobileNumber
      string normalizedPhone
      string chatId
      string normalizedChatId
      string profilePicture
      string avatar
      string accountVisibility
      boolean emailDiscoverable
      boolean phoneDiscoverable
      boolean chatIdChanged
      timestamp chatIdChangedAt
      timestamp createdAt
      timestamp updatedAt
    }

    CHAT_ID_RESERVATIONS {
      string normalizedChatId PK
      string uid
      string chatId
      timestamp reservedAt
    }

    HISTORICAL_CHAT_IDS {
      string normalizedChatId PK
      string previousOwnerUid
      timestamp retiredAt
    }

    MESSAGE_REQUESTS {
      string pairId PK
      string senderUid
      string recipientUid
      string introMessage
      string status
      timestamp createdAt
      timestamp updatedAt
    }
```

## 2. Idempotent Migration Strategy (`backend/src/scripts/migrateUsers.js`)

For every existing document in `users`:
1. Skip or preserve existing fields (`firebaseUID`, `name`, `avatar`, `publicKey`, `encryptedPrivateKey`, `contacts`, `meta`, `chats`, `groups`).
2. Populate defaults if missing:
   - `uid = doc.id`
   - `fullName = data.fullName || data.name || 'User'`
   - `profilePicture = data.profilePicture ?? data.avatar ?? ''`
   - `accountVisibility = data.accountVisibility || 'public'`
   - `emailDiscoverable = typeof data.emailDiscoverable === 'boolean' ? data.emailDiscoverable : false`
   - `phoneDiscoverable = typeof data.phoneDiscoverable === 'boolean' ? data.phoneDiscoverable : false`
   - `chatIdChanged = typeof data.chatIdChanged === 'boolean' ? data.chatIdChanged : false`
   - `chatIdChangedAt = data.chatIdChangedAt || null`
   - `normalizedEmail`, `normalizedPhone`
3. Handle `chatId`:
   - If `data.chatId` exists, normalize (`normalizedChatId = chatId.trim().toLowerCase()`) and check `chatIdReservations/{normalizedChatId}`.
   - If not reserved, reserve it atomically for `uid`.
   - If already reserved by a *different* UID (legacy duplicate collision), preserve older/canonical holder and generate + reserve a unique `<prefix>_<5digits>` ChatID for the colliding record, flagging `migratedDuplicateResolved: true`.
   - If missing `chatId`, generate and atomically reserve a unique ChatID.
4. Rebuild `userSearchIndexes/{uid}` consistently according to privacy settings.

## 3. Backup & Rollback Procedure

1. **Before execution:** Export Firestore `users` collection to a Google Cloud Storage bucket (`gcloud firestore export gs://<backup-bucket>/pre-privacy-migration`) or run in `--dry-run` mode first to review proposed updates.
2. **Idempotency:** Running the script repeatedly produces identical state and never resets already-valid `chatId`, `chatIdChanged`, or privacy preferences.
3. **Rollback:** Restore user documents from the pre-migration GCS export and redeploy prior backend release if required.
