# FriendsFlow

FriendsFlow (formerly BIT-CHATHUB) is a real-time, end-to-end encrypted (E2EE) messaging, watch party, live screen sharing, and voice/video calling platform built as a clean **Modular Monolith** (`backend/`) paired with a layered **React + Vite** SPA (`frontend/`), backed by Firebase Authentication, Cloud Firestore, and ImageKit.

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
Populate `FIREBASE_SERVICE_ACCOUNT` (single-line JSON), `FIREBASE_API_KEY`, ImageKit keys, Brevo email credentials (`BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `BREVO_SENDER_NAME`), and DiOTP credentials (`DIOTP_API_KEY`, `DIOTP_BASE_URL`) in `backend/.env`, plus Firebase client keys (`VITE_FIREBASE_*`), `VITE_API_URL=http://localhost:5001/api/v1`, and `VITE_SOCKET_URL=http://localhost:5001` in `frontend/.env`.

### 2. Mobile OTP Setup (DiOTP by Diorbit)

FriendsFlow uses **Brevo** for Email OTP verification and **DiOTP** (`https://diotp.diorbit.com/`) exclusively for Indian mobile SMS OTP delivery during signup.

#### Obtain DiOTP Credentials
1. Create or sign in to your account at https://diotp.diorbit.com/.
2. Verify your test phone number during onboarding.
3. Open the **API Keys** section in the DiOTP dashboard and generate/copy a secret API key.

#### Configure `backend/.env`
```env
DIOTP_API_KEY=your_diotp_api_key
DIOTP_BASE_URL=https://api-diotp.diorbit.com/v1
```
- **API authentication:** DiOTP authenticates requests with `Authorization: Bearer <DIOTP_API_KEY>` (no separate API secret or template ID is required).
- **Security rule:** Never expose `DIOTP_API_KEY` in `frontend/.env` or client code, and never commit `.env` files.

#### How to Test OTP Delivery
- **Automated (mocked) tests:** Run `cd backend && npm test` to test send, verify, resend, expiry, rate limits, wallet errors, and partial delivery against mocked DiOTP endpoints (`/v1/otp/send`, `/v1/otp/verify`).
- **Live SMS delivery (Test Mode):** In a fresh DiOTP account, start the backend and frontend locally and sign up using the mobile number you verified during DiOTP onboarding (DiOTP Test Mode restricts sends to your verified number).
- **Live SMS delivery (Production):** Request Go-Live approval and top up your prepaid wallet in the DiOTP dashboard to send SMS OTPs to any valid 10-digit Indian mobile number (`+91`).

#### Common DiOTP Errors & Troubleshooting
| HTTP Status | DiOTP `error.code` | Cause & Fix |
|---|---|---|
| `401` | `unauthorized` | Missing or invalid `DIOTP_API_KEY` in `backend/.env`. Verify the key and restart the server. |
| `402` | `trial_used_up` / `insufficient_balance` | Sandbox free quota is exhausted or live wallet balance is too low. Add funds or enable live mode in DiOTP. |
| `403` | `trial_restricted` | Account is in Test Mode and target number is not your dashboard-verified test number. |
| `400` | `invalid_code` | User submitted the wrong 6-digit OTP (5 incorrect attempts invalidate the active code). |
| `409` / `410` | `not_pending` / `expired` | OTP expired (5-minute TTL) or was already verified/consumed. Use **Resend SMS OTP**. |
| `429` | `resend_cooldown`, `phone_hourly_limit`, `phone_daily_limit`, `to_many_attempts` | Cooldown (60s in app / 30s on DiOTP) or per-number/account rate ceiling reached. Wait before retrying. |

### 3. Install & Run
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

### 4. Run Verification Checks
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
