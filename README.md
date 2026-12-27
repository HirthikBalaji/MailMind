# MailMind

[![CI](https://github.com/HirthikBalaji/MailMind/actions/workflows/ci.yml/badge.svg)](https://github.com/HirthikBalaji/MailMind/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6.svg)](tsconfig.json)
[![Next.js](https://img.shields.io/badge/Next.js-15-000000.svg)](package.json)

> **Your inbox, understood.**

MailMind is a production-grade, privacy-first AI personal email intelligence assistant for Google Gmail powered by **NVIDIA Nemotron 3 Ultra 550B A55B** (`nvidia/nemotron-3-ultra-550b-a55b`).

---

## Key Capabilities

- **Strictly Read-Only Gmail OAuth 2.0**: Connects with `gmail.readonly`, PKCE, CSRF state validation, AES-256-GCM encrypted token storage, and `HttpOnly` signed session cookies. Never sends, edits, or deletes Gmail messages.
- **Full Category & Older Unread Ingestion**: Retrieves recent emails across **Primary**, **Updates**, **Promotions**, **Social**, **Forums**, and optional **Spam**, plus **older unread emails** regardless of age while excluding Trash.
- **Incremental Sync & Background Workers**: Powered by Redis + BullMQ workers with Gmail History API checkpoints, optional Google Cloud Pub/Sub push webhooks, and periodic polling fallback.
- **Multi-Stage AI Pipeline (NVIDIA NIM)**:
  - **Stage A**: Individual email understanding & prompt-injection isolation (`<UNTRUSTED_EMAIL_DATA>` boundaries).
  - **Stage B**: Holistic thread summarization & unanswered-question / pending-reply detection.
  - **Stage C**: Transparent deterministic 7-factor priority scoring (`P0`–`P4`) calibrated by user feedback.
  - **Stage D**: Action-item extraction & timezone-aware deadline resolution (explicit vs AI-inferred).
  - **Stage E**: Personalized executive Daily Briefing.
- **Command Center UI & PWA**: Apple-inspired interface for desktop, tablet, and mobile featuring Top 10 Priorities, source-grounded Email Detail Panel with direct Gmail links, Task & Reminder manager, streaming Hybrid AI Search with citations, and full data-deletion controls.

---

## Architecture

```
Browser (Next.js App Router / React / TanStack Query)
   │  HttpOnly SameSite Session Cookie + CSRF Check
   ▼
Next.js API Routes (Auth, Dashboard, Emails, Tasks, Search, Settings, Privacy, Webhooks)
   │                                │
   │ Enqueues BullMQ jobs           │ Queries indexed intelligence
   ▼                                ▼
Redis + BullMQ Queues          PostgreSQL (Prisma ORM)
   │
   ▼
Dedicated Worker (`src/worker/index.ts`)
   ├── Gmail Ingestion Engine (Initial Window + Older Unread + Categories + History API)
   └── Multi-Stage AI Pipeline (NVIDIA NIM `nvidia/nemotron-3-ultra-550b-a55b`)
```

---

## Quick Start (Local Development)

### 1. Prerequisites
- Node.js 20+
- PostgreSQL 16+
- Redis 7+

### 2. Configure Environment

```bash
cp .env.example .env
```

Generate secrets and configure Google OAuth & NVIDIA NIM in `.env`:

```bash
openssl rand -hex 32   # SESSION_SECRET
openssl rand -hex 32   # TOKEN_ENCRYPTION_KEY (64 hex chars / 32 bytes)
```

### 3. Install & Migrate

```bash
npm install
npx prisma generate
npx prisma migrate dev
```

### 4. Start Web Server & Worker

```bash
# Run Next.js and BullMQ worker together
npm run dev:all

# Or in separate terminals
npm run dev
npm run worker
```

Open [http://localhost:3000](http://localhost:3000).

---

## Docker Production Deployment

```bash
cp .env.example .env
# Populate credentials & secrets in .env
docker compose up --build -d
```

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for Google OAuth restricted-scope verification, Cloud Pub/Sub push setup, and Linux deployment steps.

---

## Verification & Scripts

```bash
npm run typecheck     # Strict TypeScript check
npm run lint          # ESLint check
npm test              # Vitest unit & PostgreSQL integration suite
npm run test:e2e      # Playwright desktop & mobile Chrome E2E suite
npm run build         # Production Next.js build
npm run worker:build  # Production worker compilation
```

---

## Documentation & Policies

- [Architecture](docs/ARCHITECTURE.md)
- [Deployment Guide](docs/DEPLOYMENT.md)
- [Troubleshooting Guide](docs/TROUBLESHOOTING.md)
- [Project Status](PROJECT_STATUS.md)
- [Security Policy](SECURITY.md)
- [Contributing Guide](CONTRIBUTING.md)
- [MIT License](LICENSE)
