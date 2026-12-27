# MailMind Deployment Guide

## Prerequisites

- Linux server (Ubuntu 22.04+, Debian 12+, or managed container runtime) with Docker & Docker Compose, OR Node.js 20+, PostgreSQL 16+, and Redis 7+.
- Google Cloud Console OAuth 2.0 Web Application credentials.
- NVIDIA NIM API key for `nvidia/nemotron-3-ultra-550b-a55b` (or compatible NIM endpoint).

## 1. Configure Secrets & Environment

Copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

Generate cryptographic keys:

```bash
# SESSION_SECRET (32+ bytes)
openssl rand -hex 32

# TOKEN_ENCRYPTION_KEY (exact 64 hex chars / 32 bytes for AES-256-GCM)
openssl rand -hex 32
```

Populate Google OAuth and NVIDIA NIM credentials in `.env`.

## 2. Google Cloud OAuth & Compliance Checklist

1. In Google Cloud Console -> **APIs & Services -> Library**, enable **Gmail API**.
2. Configure **OAuth consent screen**:
   - App name: `MailMind`
   - Scopes: `openid`, `userinfo.email`, `userinfo.profile`, and strictly `https://www.googleapis.com/auth/gmail.readonly`.
3. Create **OAuth 2.0 Client ID** (Web application):
   - Authorized Redirect URI: `https://your-domain.com/api/auth/google/callback` (or `http://localhost:3000/api/auth/google/callback` locally).
4. **Before Public Distribution**:
   - `gmail.readonly` is a Google **Restricted Scope**. Submit Google OAuth app verification, publish an accurate Privacy Policy & Terms of Service, comply with the Gmail API User Data Policy (Limited Use requirements), and complete any required CASA security assessment.
5. Optional Push Notifications (Cloud Pub/Sub):
   - Configure `GOOGLE_PUBSUB_TOPIC` (`projects/<project>/topics/<topic>`) and `GMAIL_WEBHOOK_VERIFICATION_TOKEN`.
   - Point your Pub/Sub push subscription to `https://your-domain.com/api/webhooks/gmail?token=<GMAIL_WEBHOOK_VERIFICATION_TOKEN>`.

## 3. Docker Production Deployment

```bash
docker compose build
docker compose up -d
```

Services launched:
- `postgres` (PostgreSQL 16 with persistent volume)
- `redis` (Redis 7 with AOF persistence)
- `migrate` (runs `npx prisma migrate deploy`)
- `web` (Next.js standalone server on port `3000`, healthchecked via `/api/health`)
- `worker` (Dedicated BullMQ ingestion & NVIDIA NIM AI worker `node dist/worker/index.js`)

## 4. Non-Docker Linux Deployment

```bash
npm ci
npx prisma generate
npx prisma migrate deploy
npm run build
npm run worker:build

# Terminal 1 (Web Server)
npm run start

# Terminal 2 (Background Worker)
npm run worker:start
```

Place Nginx or Caddy in front with TLS termination (`https://`) and forward `X-Forwarded-Proto` / `Host`.

## 5. Database Backups

```bash
pg_dump "$DATABASE_URL" --format=custom --file="mailmind-backup-$(date +%F).dump"
```
