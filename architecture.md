# BIT-CHATHUB Architecture

This document summarizes the implemented **BIT-CHATHUB** architecture across backend, frontend, database, real-time transport, and security boundaries.

## High-Level Architecture

```mermaid
flowchart TD
    Browser["React SPA (Vite + Web Crypto + IndexedDB)"]
    API["Express 5 REST API (/api/v1)"]
    WS["Socket.IO Real-Time Server"]
    Auth["Firebase Authentication"]
    DB["Cloud Firestore (Source of Truth)"]
    Media["ImageKit Media CDN"]
    Cron["Hourly Cleanup Cron (48h TTL)"]
    Redis["Optional Redis Pub/Sub Adapter"]

    Browser -->|"HTTPS + Firebase ID Token"| API
    Browser -->|"WSS + Handshake Auth Token"| WS
    Browser <-->|"WebRTC P2P Media"| Browser
    API -->|"Verify ID Tokens"| Auth
    WS -->|"Verify Handshake Token"| Auth
    API -->|"Repositories (Batches/Queries)"| DB
    WS -->|"Repositories (Persist-First)"| DB
    API -->|"Validated Uploads"| Media
    Cron -->|"Query Expired Uploads"| DB
    Cron -->|"Delete Expired Media"| Media
    WS -.->|"REDIS_URL (Multi-Node)"| Redis
```

## Core Architectural Principles

1. **Layered Modular Monolith**: The backend cleanly separates Presentation/Transport (`src/http/`, `src/realtime/`), Application (`src/services/`), Domain (`src/domain/`), and Infrastructure (`src/repositories/`, `src/infrastructure/`, `src/jobs/`).
2. **Dependency Injection**: `createApp` (`backend/src/app.js`) composes repositories, services, controllers, and external adapters via factory functions, allowing isolated unit and integration testing without live cloud credentials.
3. **Database as Source of Truth**: Persisted messages, contacts, groups, wrapped keys, and finished games reside in Cloud Firestore. Socket.IO handles real-time fan-out, typing, presence, WebRTC signaling, and transient game moves.
4. **Zero-Knowledge E2EE**: Identity keys (`ECDH P-256`) are generated and stored per-UID in the browser's IndexedDB (`bitchat-keys`). Shared symmetric keys are derived locally via ECDH + HKDF-SHA256 (`AES-GCM` 256-bit). Encrypted recovery backups use `PBKDF2-SHA256` (100,000 iterations).
5. **Identity Integrity**: Neither REST controllers nor Socket.IO handlers trust client-supplied sender UIDs or emails; `req.user.uid` and `socket.data.user.uid` are derived exclusively from verified Firebase ID tokens.
