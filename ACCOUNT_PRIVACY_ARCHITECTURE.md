# Account Privacy Architecture

## 1. Existing Codebase Audit Findings

Before designing the new privacy and discovery system, we audited the existing BIT-CHATHUB codebase:

- **Signup & Sync (`frontend/src/components/Signup.jsx`, `frontend/src/context/AuthContext.jsx`, `backend/src/services/authService.js`):**
  - Collects only `name`, `email`, `password`, and `recoveryPassphrase`. Does not collect `mobileNumber`, `confirmPassword`, or optional profile picture at registration.
  - Creates `users/{uid}` with `{ name, email, avatar, chatId, firebaseUID, publicKey, encryptedPrivateKey, createdAt }`. Missing `accountVisibility`, `emailDiscoverable`, `phoneDiscoverable`, `chatIdChanged`, `chatIdChangedAt`, `normalizedEmail`, `normalizedPhone`, `normalizedChatId`.
- **ChatID Generation (`backend/src/domain/chatId.js`, `backend/src/repositories/userRepository.js`):**
  - Generates random 4-char prefix + `[@#$]` + 4 digits (e.g., `alic@1001`) checked via a non-atomic `where('chatId', '==', ...)` query. Vulnerable to race conditions under concurrent signups, lacks reserved-word checks, has no availability checker, and has no one-time change workflow or historical reservation.
- **User Discovery (`backend/src/services/userService.js`, `frontend/src/components/sidebar/NewChatDrawer.jsx`):**
  - Only supports exact `chatId` queries. No privacy mode distinction (`PUBLIC` vs `PRIVATE`), no email/phone discovery toggles, no blocked-user filtering.
- **Direct Messaging (`backend/src/services/chatService.js`, `backend/src/realtime/handlers/chatHandler.js`):**
  - Allows any authenticated user to immediately send `send_message` to any `targetUid` without checking recipient privacy (`PRIVATE`), message request acceptance, or block lists.
- **Firestore Security Rules (`firestore.rules`):**
  - `users/{userId}` allows `get` to any signed-in user (exposing private fields) and allows `write` by `request.auth.uid == userId` (allowing clients to mutate `chatId`, `chatIdChanged`, or privacy flags directly).

## 2. Target Architecture

```mermaid
flowchart TB
    Client["React SPA (Auth, Privacy, Discovery, Requests, Chat)"]
    API["Express REST API (/api/v1)"]
    Socket["Socket.IO Server (Auth + Authorization)"]

    subgraph Services["Backend Domain & Application Layer"]
        ChatIdSvc["ChatIdService (Format, Availability, Atomic 1-Time Change)"]
        PrivacySvc["PrivacyService (Visibility, Toggles, Blocks)"]
        DiscoverySvc["DiscoveryService (Public/Private Rule Engine)"]
        RequestSvc["MessageRequestService (Pending/Accept/Decline/Block)"]
        ChatSvc["ChatService (Hybrid Permission Gate)"]
    end

    subgraph Firestore["Cloud Firestore"]
        Users["users/{uid}"]
        Res["chatIdReservations/{normalizedChatId}"]
        Hist["historicalChatIds/{normalizedChatId}"]
        Idx["userSearchIndexes/{uid}"]
        Req["messageRequests/{pairId}"]
        Blk["blockedUsers/{pairId}"]
    end

    Client -->|HTTPS + Bearer ID Token| API
    Client -->|WSS + Token| Socket
    API --> Services
    Socket --> ChatSvc
    Socket --> RequestSvc
    Services --> Firestore
```

## 3. Account Types & Enforcement Matrix

| Account Visibility | Allowed Discovery Methods | Direct Messaging | Message Request Required |
|---|---|---|---|
| `public` (default) | Exact ChatID, Name, Email (`emailDiscoverable: true`), Phone (`phoneDiscoverable: true`) | Yes (unless blocked) | No |
| `private` | Exact ChatID, Exact `Name + ChatID` | Only after accepted request (or existing conversation/contact) | Yes (single pending intro request) |

**Key boundary:** Account visibility and PII visibility are independent. Even for `public` accounts, search responses and public profiles never return full `email`, `mobileNumber`, `firebaseUID`, or private backup keys.

## 4. Permission Gate in Messaging

Every conversation start, `send_message`, `call_user`, and `create_game` checks:
1. Sender and recipient are valid users.
2. Neither user has blocked the other (`blockedUsers`).
3. If recipient `accountVisibility === 'private'`:
   - Allowed only if an established contact/chat relation exists OR a `messageRequests` record between them has status `'accepted'`.
   - Otherwise rejected (`403` / socket `message_error`).
