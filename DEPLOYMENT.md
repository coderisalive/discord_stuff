# Deployment & Operations Guide — BIT-CHATHUB

## Deployment Architecture

```mermaid
flowchart TD
    Users["End Users (Web / PWA)"]
    CDN["Frontend Static Host (Vercel / Nginx Container)"]
    API["Backend Container (Render / Fly / ECS)"]
    FB["Firebase Auth + Cloud Firestore"]
    IK["ImageKit CDN"]
    Redis["Redis (Optional Socket.IO Adapter)"]

    Users -->|"HTTPS"| CDN
    Users -->|"HTTPS / WSS"| API
    API --> FB
    API --> IK
    API -.-> Redis
```

## 1. Local Docker Compose
1. Copy `backend/.env.example` to `backend/.env` and `frontend/.env.example` to `frontend/.env` and fill in Firebase/ImageKit credentials.
2. Build and start services:
   ```bash
   docker compose up --build
   ```
3. Backend listens on `http://localhost:5001` (health check `GET /health`), frontend on `http://localhost:5173`.

## 2. Environment Variables
- **Backend** (validated on startup via Zod in `backend/src/config/env.js`):
  - `NODE_ENV` (`development` | `test` | `production`)
  - `PORT` (default `5001`)
  - `CORS_ORIGINS` (comma-separated origins)
  - `FIREBASE_SERVICE_ACCOUNT`, `FIREBASE_API_KEY`, optional `FIREBASE_DATABASE_URL`
  - `IMAGEKIT_PUBLIC_KEY`, `IMAGEKIT_PRIVATE_KEY`, `IMAGEKIT_URL_ENDPOINT`
  - Optional `REDIS_URL` for multi-instance Socket.IO fan-out
- **Frontend** (`frontend/.env` / hosting build args):
  - `VITE_API_URL` (e.g. `https://api.example.com/api/v1`)
  - `VITE_SOCKET_URL` (e.g. `https://api.example.com`)
  - `VITE_FIREBASE_*` and optional `VITE_GIPHY_API_KEY`, `VITE_ICE_SERVERS`

## 3. Firestore Rules & Indexes Deployment
```bash
firebase deploy --only firestore:rules,firestore:indexes
```

## 4. Operational Readiness
- **Health Checks**: Use `GET /api/v1/health/live` for liveness and `GET /api/v1/health/ready` for readiness.
- **Graceful Shutdown**: `backend/index.js` handles `SIGTERM` and `SIGINT`, stopping the hourly cleanup cron, closing Socket.IO connections, and draining the HTTP server with a 10s force-exit timeout.
- **Structured Logging**: JSON logs emitted to stdout/stderr with automatic redaction of credentials and key material.
