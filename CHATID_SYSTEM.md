# ChatID System & One-Time Change Specification

## 1. Identifier Rules & Normalization

- **Auto-generated format (signup / migration):** `<prefix>_<5 digits>` (e.g., `alex_73182`, `prem_48291`), where `<prefix>` is 3-12 lowercase alphanumeric characters derived from full name or email local-part, padded/trimmed cleanly.
- **Custom user-selected format (one-time change):**
  - Case-insensitive; normalized as `chatId.trim().toLowerCase()`.
  - Allowed characters: `a-z`, `0-9`, and `_` (cannot start or end with `_`, no consecutive `__`).
  - Length: `4` to `24` characters.
  - Reserved blocklist rejected: `admin`, `administrator`, `support`, `system`, `root`, `moderator`, `official`, `bitchat`, `bitchathub`, `chathub`, `help`, `security`, `staff`, `null`, `undefined`, `anonymous`.
  - Legacy migrated IDs (e.g. `alic@1001`, `bob#2002`) remain valid for lookup and login until changed once by the owner.

## 2. Atomic Reservation & Historical Locking

Two dedicated collections guarantee uniqueness and prevent reuse of old ChatIDs:

- `chatIdReservations/{normalizedChatId}`: `{ uid, chatId, normalizedChatId, reservedAt }`
- `historicalChatIds/{normalizedChatId}`: `{ previousOwnerUid, retiredAt }`

## 3. One-Time Lifetime Change Flow

```mermaid
sequenceDiagram
    actor U as User
    participant FE as ChatID Settings UI
    participant API as Backend API
    participant TX as Firestore Transaction

    U->>FE: Types desired ChatID
    Note over FE: Debounce 350ms
    FE->>API: GET /api/v1/chat-id/availability?chatId=...
    API-->>FE: { available, reason, suggestions }
    U->>FE: Confirms change in dialog
    FE->>API: PUT /api/v1/chat-id { newChatId }
    API->>TX: Run atomic transaction
    TX->>TX: Read users/{uid} (verify chatIdChanged == false)
    TX->>TX: Read chatIdReservations/{newNorm} & historicalChatIds/{newNorm}
    alt Any check fails
        TX-->>API: Throw Conflict / ValidationError / Forbidden
    else Valid & available
        TX->>TX: Delete chatIdReservations/{oldNorm}
        TX->>TX: Set historicalChatIds/{oldNorm} (permanent lock)
        TX->>TX: Set chatIdReservations/{newNorm} -> { uid }
        TX->>TX: Update users/{uid} (chatId, normalizedChatId, chatIdChanged=true, chatIdChangedAt)
        TX->>TX: Update userSearchIndexes/{uid}
        TX-->>API: Success
    end
    API-->>FE: Updated profile (edit permanently disabled)
```

## 4. Invariants

1. Initial auto-generation sets `chatIdChanged = false`, `chatIdChangedAt = null`.
2. Direct writes to `users/{uid}` are blocked in `firestore.rules` so clients cannot reset `chatIdChanged` or forge `chatId`.
3. Old ChatIDs enter `historicalChatIds/{oldNormalized}` atomically inside the same transaction and can never be claimed by any user (including the original owner).
4. Existing 1:1 chats (`chats/{uid1_uid2}`), groups, contacts, and stories continue using `firebaseUID` and are completely unaffected.
