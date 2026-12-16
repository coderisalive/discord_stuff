# User Discovery & Privacy-Aware Search

## 1. Supported Search Modes

The unified endpoint `GET /api/v1/users/search?q=<input>&mode=<auto|chatId|name|nameChatId|email|phone>&limit=20&cursor=...` evaluates normalized queries against `userSearchIndexes`:

| Query Input Pattern | `PUBLIC` Account | `PRIVATE` Account |
|---|---|---|
| Exact `chatId` (case-insensitive) | Returned | Returned |
| Exact `Full Name + ChatID` (`nameChatId` or `"Alex Rivera alex_73182"` / `chatId` + `name` param) | Returned | Returned (both exact normalized name and exact ChatID must match) |
| Name prefix / exact name (`mode=name`) | Returned | **Never returned** |
| Exact normalized email (`emailDiscoverable === true`) | Returned | **Never returned** (`emailDiscoverable` ignored for private) |
| Exact normalized E.164 phone (`phoneDiscoverable === true`) | Returned | **Never returned** (`phoneDiscoverable` ignored for private) |

## 2. Privacy-Safe Search Index (`userSearchIndexes/{uid}`)

- `uid` (server-side reference only, never emitted in search API responses)
- `fullName`, `normalizedName`, `nameTokens` (array of lowercase prefixes/words stored **only when `accountVisibility === 'public'`**, cleared immediately when switched to `'private'`)
- `chatId`, `normalizedChatId`
- `emailHash` (HMAC-SHA256 of normalized email stored only when `accountVisibility === 'public' && emailDiscoverable === true`, `null` otherwise)
- `phoneHash` (HMAC-SHA256 of normalized E.164 phone stored only when `accountVisibility === 'public' && phoneDiscoverable === true`, `null` otherwise)
- `avatar`, `accountVisibility`, `publicKey`

Hashing discoverable email and phone values with a server secret ensures private contact strings are never stored in search indexes or leaked on unauthorized queries.

## 3. Output Redaction & Relationship Status

Every search result returned to the frontend contains strictly:
- `displayName` / `name`
- `chatId`
- `avatar`
- `accountVisibility` (`public` | `private`)
- `publicKey` (for E2EE session readiness)
- `mutualFriendsCount`
- `relationshipStatus`: `connected` | `pending_outgoing` | `pending_incoming` | `declined` | `none`

Never returned in discovery responses: `email`, `mobileNumber`, `firebaseUID`, `encryptedPrivateKey`, or `chatIdChanged`.
