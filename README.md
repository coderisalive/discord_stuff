# BIT-CHATHUB

BIT-CHATHUB is a real-time, end-to-end encrypted (E2EE) messaging, voice/video calling, and interactive mini-games platform built as a clean **Modular Monolith** (`backend/`) paired with a layered **React + Vite** SPA (`frontend/`), backed by Firebase Authentication, Cloud Firestore, and ImageKit.

## Architecture Overview

- **Frontend (`frontend/`)**: React 19 + Vite SPA using separated service clients (`services/apiClient.js`, `services/api.js`, `services/cryptoService.js`), focused contexts (`AuthContext`, `SocketContext`, `CallingContext`), custom hooks (`useChatMessages`, `useVoiceRecorder`, `useViewOnceBurn`, `useChatsList`), and modular UI components protected by an `ErrorBoundary`.
- **Backend (`backend/`)**: Layered Node.js + Express 5 + Socket.IO modular monolith with explicit separation across Transport (`http/`, `realtime/`), Application (`services/`), Domain (`domain/`), and Infrastructure (`repositories/`, `infrastructure/`, `jobs/`).
- **Database & Auth**: Firebase Authentication (JWT ID tokens verified server-side on every REST and Socket.IO connection) and Cloud Firestore with hardened `firestore.rules`.
- **Media Storage**: ImageKit with MIME/size validation and an hourly `node-cron` cleanup job for ephemeral chat uploads (48-hour TTL).

## Quick Start (Local Development)

### Prerequisites
- Node.js 20+ (tested on Node 24)
- Firebase project (Authentication + Cloud Firestore enabled)
- ImageKit account (optional for media uploads)

### 1. Configure Environment Variables
```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```
Populate `FIREBASE_SERVICE_ACCOUNT` (single-line JSON), `FIREBASE_API_KEY`, ImageKit keys in `backend/.env`, and Firebase client keys (`VITE_FIREBASE_*`) + `VITE_API_URL=http://localhost:5001/api/v1` + `VITE_SOCKET_URL=http://localhost:5001` in `frontend/.env`.

### 2. Install & Run
```bash
# Backend
cd backend
npm install
npm run dev

# Frontend (in a separate terminal)
cd frontend
npm install
npm run dev
```

### 3. Run Verification Checks
```bash
# Backend lint & tests
cd backend && npm run lint && npm test

# Frontend lint, tests & production build
cd frontend && npm run lint && npm test && npm run build
```

## Documentation Index

- [architecture.md](./architecture.md) — High-level & low-level architecture overview
- [SYSTEM_DESIGN.md](./SYSTEM_DESIGN.md) — System design, data flows, scalability, and delivery guarantees
- [LOW_LEVEL_DESIGN.md](./LOW_LEVEL_DESIGN.md) — Module responsibilities, interfaces, and frontend/backend layering
- [DATABASE_DESIGN.md](./DATABASE_DESIGN.md) — Firestore schema, ER diagram, indexing, and lifecycle
- [API_DOCUMENTATION.md](./API_DOCUMENTATION.md) — Versioned `/api/v1` REST endpoints and Socket.IO event contracts
- [SECURITY.md](./SECURITY.md) — Threat model, E2EE design, auth/authz, and OWASP controls
- [DEPLOYMENT.md](./DEPLOYMENT.md) — Docker, environment setup, health checks, and production checklist
- [TESTING.md](./TESTING.md) — Automated test strategy and execution guide
- [DECISIONS/](./DECISIONS/) — Architecture Decision Records (ADRs)
