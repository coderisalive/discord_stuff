# ADR-001: Modular Monolith with Layered Clean Architecture

- **Status**: Accepted
- **Context**: `backend/index.js` mixed Express setup, inline REST endpoints, Socket.IO handlers, Firestore queries, and cron jobs in a single 480-line file, creating tight coupling and preventing unit/integration testing without live cloud credentials.
- **Decision**: Restructure the backend as a **Modular Monolith** with explicit layers: `domain/` (pure rules & validators), `repositories/` (Firestore persistence), `services/` (use-case orchestration & authorization), `http/` (Express controllers/routes/middleware), `realtime/` (Socket.IO auth & handlers), and `infrastructure/` (Firebase, ImageKit, logger). Wire dependencies through `createApp()`.
- **Alternatives Considered**: Splitting into separate microservices (messaging, auth, games, media). Rejected under KISS/YAGNI as premature distribution complexity for current scale.
- **Trade-offs**: Slightly more boilerplate per feature (route -> controller -> service -> repository) in exchange for testability, clear ownership, and straightforward future extraction if a bounded context needs independent scaling.
