# ADR-002: Authenticated Socket.IO & Idempotent At-Least-Once Message Delivery

- **Status**: Accepted
- **Context**: Socket.IO previously allowed unauthenticated connections, trusted `senderUid`/`from`/`playerId` from client payloads, and created duplicate Firestore records if a client retried a send after reconnect.
- **Decision**:
  1. Enforce Firebase ID token verification in `socketAuth.js` (`socket.handshake.auth.token`) and derive sender identity strictly from `socket.data.user.uid`.
  2. Attach client-generated `clientMessageId` and deduplicate in `chatService`/`groupService` before writing to Firestore.
  3. Provide an optional `REDIS_URL` adapter hook in `socketServer.js` for horizontal scaling without requiring Redis in single-node deployments.
- **Alternatives Considered**: Exactly-once distributed transactions with Kafka/broker queues. Rejected as unnecessary infrastructure for current requirements; at-least-once + idempotent persistence gives safe retry semantics cleanly.
- **Trade-offs**: Clients must generate and retain `clientMessageId` across retries; `findMessageByClientId` adds one indexed check per new message.
