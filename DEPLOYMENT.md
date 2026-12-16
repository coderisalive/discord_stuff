# Deployment & Hosting Guide — FriendsFlow

Complete step-by-step guide to build, verify, and deploy **FriendsFlow** (`BIT-CHATHUB`) to production using **Vercel** (frontend), **Render / Railway** (backend with Docker), or **Docker Compose** (VPS self-hosting).

> **Security rule:** Never commit `backend/.env`, `frontend/.env`, or `backend/firebase-service-account.json` to Git. Always configure secrets directly in your hosting provider's environment variable dashboard.

---

## Deployment Architecture

```mermaid
flowchart TD
    Users["End Users (Web / Mobile PWA)"]
    CDN["Frontend Static Host (Vercel / Nginx)"]
    API["Backend Node Container (Render / Railway / VPS)"]
    FB["Firebase Auth + Cloud Firestore"]
    IK["ImageKit Media CDN"]
    BREVO["Brevo Email OTP API"]
    DIOTP["DiOTP SMS OTP API"]
    DISK["Persistent Disk (Watch Party Movies)"]
    Redis["Redis (Optional Socket.IO Adapter)"]

    Users -->|"HTTPS"| CDN
    Users -->|"HTTPS + WSS (Socket.IO)"| API
    API --> FB
    API --> IK
    API --> BREVO
    API --> DIOTP
    API --> DISK
    API -.-> Redis
```

---

## Pre-Deployment Checklist

Run these checks locally from the repository root before deploying:

1. **Confirm secrets are gitignored** (should print nothing):
   ```bash
   git status --short backend/.env frontend/.env backend/firebase-service-account.json
   ```
2. **Run backend lint and tests**:
   ```bash
   cd backend
   npm run lint
   npm test
   ```
3. **Run frontend lint, tests, and production build**:
   ```bash
   cd frontend
   npm run lint
   npm test
   npm run build
   ```
   A passing build outputs static and PWA assets inside `frontend/dist/`.

---

## Step 1: Push Your Code to GitHub

1. Stage and verify only safe project files are tracked:
   ```bash
   git status
   ```
2. Commit and push to your repository:
   ```bash
   git add .
   git commit -m "Prepare FriendsFlow for production deployment"
   git push -u origin main
   ```

---

## Step 2: Deploy Firestore Rules & Indexes

Deploy [firestore.rules](firestore.rules) and [firestore.indexes.json](firestore.indexes.json) so user profiles, contacts, groups, message requests, and ChatID lookups work securely in production:

```bash
npx firebase-tools login
npx firebase-tools deploy --only firestore:rules,firestore:indexes
```

If you have not initialized Firebase CLI locally yet, pass your Firebase Project ID explicitly:

```bash
npx firebase-tools deploy --project <your-firebase-project-id> --only firestore:rules,firestore:indexes
```

---

## Step 3: Deploy the Backend (Render or Railway)

Because **FriendsFlow** relies on persistent Socket.IO WebSockets, HTTP `Range` video streaming, and `ffprobe`, deploy the backend as a **long-running Docker Web Service** (do not deploy the Express backend as serverless functions).

The included [backend/Dockerfile](backend/Dockerfile) installs `ffmpeg` (`ffprobe` support for Watch Party), installs production dependencies via `npm ci --omit=dev`, exposes port `5001`, and runs `node index.js` with graceful `SIGTERM`/`SIGINT` shutdown.

### 3.1 Service Settings
- **Platform:** Render (Web Service) or Railway (Service from GitHub repo)
- **Root Directory:** `backend`
- **Runtime / Environment:** `Docker` (auto-detects `backend/Dockerfile`)
- **Health Check Path:** `/api/v1/health/ready`

### 3.2 Persistent Storage (Watch Party Movies)
Cloud containers reset ephemeral storage on restarts or deploys. If you enable Watch Party uploads in production:
1. Attach a **Persistent Disk** (e.g., mounted at `/var/data/movies`).
2. Set `MOVIE_STORAGE_DIR=/var/data/movies` in your backend environment variables.

### 3.3 Backend Environment Variables
Copy values from your local `backend/.env` and `backend/firebase-service-account.json` into your host dashboard (reference [backend/.env.example](backend/.env.example)):

| Variable | Required | Value / Notes |
|---|---|---|
| `NODE_ENV` | Yes | `production` |
| `PORT` | Yes | `5001` (or host-assigned port) |
| `LOG_LEVEL` | No | `info` |
| `CORS_ORIGINS` | Yes | Production frontend URL(s), e.g. `https://your-app.vercel.app` |
| `FIREBASE_SERVICE_ACCOUNT` | Yes | Single-line minified JSON string of your Firebase Admin service account |
| `FIREBASE_API_KEY` | Yes | Firebase Web API key |
| `FIREBASE_DATABASE_URL` | No | Firebase Realtime Database URL if used |
| `IMAGEKIT_PUBLIC_KEY` | Yes | ImageKit public key |
| `IMAGEKIT_PRIVATE_KEY` | Yes | ImageKit private key |
| `IMAGEKIT_URL_ENDPOINT` | Yes | ImageKit URL endpoint (e.g. `https://ik.imagekit.io/<your-id>`) |
| `BREVO_API_KEY` | Yes | Brevo v3 API key (for signup email OTPs) |
| `BREVO_SENDER_EMAIL` | Yes | Verified sender email in Brevo |
| `BREVO_SENDER_NAME` | No | `FriendsFlow` (or your verified sender name) |
| `BREVO_SMS_SENDER` | No | `FriendsFlow` |
| `DIOTP_API_KEY` | Yes | DiOTP Bearer API key (for mobile SMS OTPs) |
| `DIOTP_BASE_URL` | Yes | `https://api-diotp.diorbit.com/v1` |
| `MOVIE_STORAGE_DIR` | Recommended | Persistent disk mount path, e.g. `/var/data/movies` |
| `MOVIE_DOWNLOAD_SECRET` | Yes | Random 32+ character hex secret (keeps download HMAC tokens valid across restarts) |
| `REDIS_URL` | Optional | Redis connection URL if scaling to multiple backend replicas |

> **Tip (Single-line JSON for `FIREBASE_SERVICE_ACCOUNT`):** You can print a valid single-line JSON string locally in PowerShell with:
> `node -e "console.log(JSON.stringify(require('./backend/firebase-service-account.json')))"`

### 3.4 Verify Backend Health
Once deployed, open:
```text
https://<your-backend-domain>/api/v1/health/ready
```
Confirm it returns HTTP `200 OK`.

---

## Step 4: Deploy the Frontend (Vercel)

> **Important:** [frontend/.env.production](frontend/.env.production) currently sets `VITE_API_URL` and `VITE_SOCKET_URL` to a previous URL. Either update `frontend/.env.production` in Git or explicitly override `VITE_API_URL` and `VITE_SOCKET_URL` in Vercel's Environment Variables before deploying.

### 4.1 Project Settings
- **Platform:** Vercel (or Cloudflare Pages / Netlify)
- **Root Directory:** `frontend`
- **Framework Preset:** `Vite`
- **Build Command:** `npm run build`
- **Output Directory:** `dist`

### 4.2 Frontend Environment Variables
Configure these in Vercel **Project Settings → Environment Variables** (reference [frontend/.env.example](frontend/.env.example)):

| Variable | Required | Value / Notes |
|---|---|---|
| `VITE_API_URL` | Yes | `https://<your-backend-domain>/api/v1` |
| `VITE_SOCKET_URL` | Yes | `https://<your-backend-domain>` |
| `VITE_FIREBASE_API_KEY` | Yes | Firebase Web API key |
| `VITE_FIREBASE_AUTH_DOMAIN` | Yes | `<project>.firebaseapp.com` |
| `VITE_FIREBASE_PROJECT_ID` | Yes | Firebase Project ID |
| `VITE_FIREBASE_STORAGE_BUCKET` | Yes | Firebase Storage bucket |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | Yes | Firebase Messaging Sender ID |
| `VITE_FIREBASE_APP_ID` | Yes | Firebase Web App ID |
| `VITE_FIREBASE_MEASUREMENT_ID` | No | Firebase Analytics measurement ID |
| `VITE_GIPHY_API_KEY` | No | Giphy API key (for GIF picker) |
| `VITE_ICE_SERVERS` | Recommended | Optional JSON array of STUN/TURN servers for WebRTC |
| `VITE_TURN_URL` | Recommended | TURN server URL (for screen share/calls behind strict NATs) |
| `VITE_TURN_USERNAME` | Recommended | TURN username |
| `VITE_TURN_CREDENTIAL` | Recommended | TURN credential |

### 4.3 SPA Routing (Direct Route Refresh)
React Router handles `/login`, `/signup`, and workspace routes on the client. If refreshing `/login` or `/signup` returns a `404` on your static host, add a `frontend/vercel.json` rewrite:

```json
{
  "rewrites": [{ "source": "/(.*)", "destination": "/index.html" }]
}
```

---

## Step 5: Post-Deployment Configuration & Activation

1. **Update Backend `CORS_ORIGINS`:**
   Copy your deployed Vercel URL (`https://your-app.vercel.app`) into `CORS_ORIGINS` on Render/Railway and restart/redeploy the backend.
2. **Add Firebase Authorized Domain:**
   Open **Firebase Console → Authentication → Settings → Authorized domains** and add `your-app.vercel.app` (plus any custom domain).
3. **Verify Brevo Sender:**
   Confirm `BREVO_SENDER_EMAIL` is verified in your Brevo dashboard so signup email OTPs are not dropped or flagged as spam.
4. **Activate DiOTP Live Mode:**
   In [diotp.diorbit.com](https://diotp.diorbit.com/):
   - **Test Mode** restricts SMS OTPs exclusively to the phone number verified during DiOTP onboarding (other numbers return `403 trial_restricted`).
   - Request **Go-Live** approval and recharge your wallet before opening public registration.
5. **Run a Live End-to-End Smoke Test:**
   - Open your production URL.
   - Sign up with a real email + Indian mobile number (`+91` or 10 digits) and verify both Email OTP (Brevo) and SMS OTP (DiOTP).
   - Send an encrypted message and upload an image (verifies ImageKit + Socket.IO).
   - Test Profile avatar upload, ChatID search, Voice/Video Call or Screen Share, and Watch Party upload/playback.

---

## Option B: Self-Host Both Containers on a VPS (Docker Compose)

This repository includes [docker-compose.yml](docker-compose.yml), [backend/Dockerfile](backend/Dockerfile), and [frontend/Dockerfile](frontend/Dockerfile).

1. Update [frontend/.env.production](frontend/.env.production) with your production API/Socket domain (`https://api.yourdomain.com/api/v1` and `https://api.yourdomain.com`), and populate `backend/.env` and `frontend/.env` on the server.
2. Build and start both containers:
   ```bash
   docker compose up -d --build
   ```
3. Configure **Nginx** or **Caddy** with HTTPS (Let's Encrypt):
   - Route `/` → `http://127.0.0.1:5173` (with SPA fallback `try_files $uri /index.html`).
   - Route `/api` and `/socket.io` → `http://127.0.0.1:5001` with WebSocket upgrade headers:
     ```nginx
     proxy_http_version 1.1;
     proxy_set_header Upgrade $http_upgrade;
     proxy_set_header Connection "upgrade";
     proxy_set_header Host $host;
     ```

---

## Troubleshooting

| Symptom | Likely Cause | Fix |
|---|---|---|
| Browser shows CORS error on API or Socket.IO | `CORS_ORIGINS` missing exact frontend origin | Add exact `https://...` URL (no trailing slash) to backend `CORS_ORIGINS` and restart |
| `auth/unauthorized-domain` on Login/Signup | Frontend domain not whitelisted in Firebase | Add domain in **Firebase Console → Authentication → Settings → Authorized domains** |
| SMS OTP fails with `403 trial_restricted` | DiOTP key is still in Test Mode | Use your verified test number, or switch DiOTP account to **Live Mode** |
| SMS OTP fails with `402` (`insufficient_balance` / `trial_used_up`) | DiOTP free quota exhausted or wallet balance empty | Recharge DiOTP wallet or enable live billing |
| Watch Party uploaded video disappears after deploy | Container uses ephemeral storage | Attach a persistent disk and point `MOVIE_STORAGE_DIR` to the mount path |
| WebRTC calls or Screen Share stuck connecting | Strict symmetric NAT / corporate firewall | Configure `VITE_TURN_URL`, `VITE_TURN_USERNAME`, and `VITE_TURN_CREDENTIAL` |
| Direct visit to `/signup` or `/login` returns `404` | Host lacks SPA fallback rewrite | Add rewrite rule forwarding all paths to `/index.html` |
