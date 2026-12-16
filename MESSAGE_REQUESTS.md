# Hybrid Messaging & Message Request System

## 1. Hybrid Flow Overview

```mermaid
flowchart LR
    Search["Discover User"] --> Vis{"Account Visibility"}
    Vis -->|Public| DirectBtn["Button: Message"]
    DirectBtn --> InitDirect["POST /api/v1/conversations/direct { chatId }"]
    InitDirect --> ChatReady["Conversation Active Immediately"]

    Vis -->|Private| ReqBtn["Button: Send Message Request"]
    ReqBtn --> Modal["Intro Message Composer"]
    Modal --> SendReq["POST /api/v1/message-requests { recipientChatId, introMessage }"]
    SendReq --> Pending["Status: pending (Recipient Notified via Socket.IO)"]
    Pending --> Decision{"Recipient Action"}
    Decision -->|Accept| Accepted["Status: accepted -> Contacts + Chat Enabled"]
    Decision -->|Decline| Declined["Status: declined -> Normal Chat Blocked"]
    Decision -->|Block| Blocked["Blocked Entry Created -> Requests Closed"]
```

## 2. Data Model (`messageRequests/{pairId}` & `blockedUsers/{blockId}`)

- `pairId`: `${minUid}_${maxUid}` ensures at most one active request thread between two users (preventing duplicate pending spam).
- Document fields:
  - `id` (`pairId`), `senderUid`, `recipientUid`
  - `senderSnapshot`: `{ name, chatId, avatar }`
  - `recipientSnapshot`: `{ name, chatId, avatar }`
  - `introMessage` (validated string, max 500 chars)
  - `status`: `'pending' | 'accepted' | 'declined' | 'blocked'`
  - `requestCount`, `lastSentAt`, `createdAt`, `updatedAt`, `respondedAt`
- `blockedUsers/{blockerUid}_${blockedUid}`:
  - `blockerUid`, `blockedUid`, `blockedChatId`, `blockedName`, `blockedAvatar`, `createdAt`

## 3. Authorization Rules

- **Send request:** Sender cannot request themselves, cannot request a blocked pair, cannot duplicate an active `'pending'` request, and must obey cooldown limits on re-requesting after `'declined'` (rate-limited).
- **Accept / Decline:** Strictly requires `request.recipientUid === authenticatedUid` and `request.status === 'pending'`. Senders receive `403 Forbidden` if attempting to modify status.
- **Direct Chat Initiation & Socket Events:** `send_message`, `call_user`, and `create_game` validate via `chatService` / `privacyService` that neither party has blocked the other AND if the recipient is `private`, either a mutual contact entry exists or `messageRequests/{pairId}.status === 'accepted'`.
