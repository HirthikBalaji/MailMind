# MailMind Architecture

> Tagline: "Your inbox, understood."

## 1. System Overview

MailMind is a full-stack, cross-platform AI email intelligence assistant built with Next.js App Router, TypeScript (strict mode), PostgreSQL (Prisma ORM), Redis + BullMQ workers, Google Gmail API (`gmail.readonly`), and NVIDIA NIM (`nvidia/nemotron-3-ultra-550b-a55b`).

```
Browser (Next.js App Router / React / TanStack Query)
   │  HttpOnly SameSite Session Cookie + CSRF Check
   ▼
Next.js API Route Handlers (Auth, Dashboard, Emails, Tasks, Search, Settings, Webhooks)
   │                                │
   │ Enqueues jobs                  │ Reads indexed intelligence
   ▼                                ▼
Redis + BullMQ Queues          PostgreSQL (Prisma ORM)
   │
   ▼
Dedicated Worker Process (`src/worker/index.ts`)
   ├── Gmail Ingestion Engine (Initial Window + Older Unread + Categories + History API)
   └── Multi-Stage AI Intelligence Pipeline (NVIDIA NIM Nemotron 3 Ultra 550B A55B)
          ├── Stage A: Individual Email Understanding
          ├── Stage B: Thread Context Summarization
          ├── Stage C: Deterministic 7-Factor Priority Classification
          ├── Stage D: Action-Item & Timezone-Aware Deadline Extraction
          └── Stage E: Daily Briefing Generation
```

## 2. Security & Privacy Boundaries

- **Least-Privilege OAuth**: Requests `openid`, `userinfo.email`, `userinfo.profile`, and strictly `https://www.googleapis.com/auth/gmail.readonly`. Never modifies or sends mail.
- **Encryption at Rest**: Google OAuth access & refresh tokens are encrypted using AES-256-GCM (`TOKEN_ENCRYPTION_KEY`) with unique random IVs and auth tags before storage.
- **Session Isolation**: Session identifiers are stored in `HttpOnly`, `SameSite=Lax`, HMAC-SHA256 signed cookies (`SESSION_SECRET`) backed by PostgreSQL `Session` records. Every DB query scopes strictly by `userId`.
- **Prompt Injection Defense**: All untrusted email headers, bodies, and attachments are sanitized, delimited with untrusted-data markers, and excluded from system control. AI outputs are parsed and validated with Zod schemas; raw reasoning traces are stripped.
- **HTML Safety**: Original HTML bodies are sanitized server-side with strict allowlists removing `<script>`, inline event handlers, iframes, and active/remote content by default.
- **Secret Protection**: `NVIDIA_NIM_API_KEY`, `GOOGLE_CLIENT_SECRET`, `SESSION_SECRET`, and `TOKEN_ENCRYPTION_KEY` exist exclusively server-side and are never serialized to client bundles or logs.

## 3. Data & Queue Pipeline

1. **Initial Sync**: Fetches Gmail labels, messages within `recentWindowDays` across configured categories (`Primary`, `Promotions`, `Social`, `Updates`, `Forums`, optional `Spam`), plus **all unread messages regardless of age** (`is:unread -in:trash`).
2. **Incremental Sync**: Uses `users.history.list` via checkpointed `historyId`, triggered by Cloud Pub/Sub webhooks (`/api/webhooks/gmail`) or repeatable BullMQ polling jobs.
3. **Idempotency**: Email records upserted by `(userId, gmailMessageId)`; threads grouped by `(userId, gmailThreadId)`; AI processing skips unchanged messages unless content/thread context/analysis version/user settings change.

## 4. Development Roadmap

- **Phase 1**: Repository inspection, architecture, toolchain, project structure.
- **Phase 2**: Database schema, environment validation, Apple-inspired design system & UI foundation.
- **Phase 3**: Google OAuth 2.0, encrypted token store, session management, disconnect.
- **Phase 4**: Gmail ingestion engine, category resolution, MIME/HTML normalization, thread grouping.
- **Phase 5**: PostgreSQL migrations, Redis & BullMQ queues, dedicated background worker, progress API.
- **Phase 6**: `AIProvider` abstraction, NVIDIA NIM Nemotron integration, telemetry, Zod repair & fallback.
- **Phase 7**: Multi-stage AI intelligence pipeline (A–E), deterministic 7-factor scorer, relative date parsing.
- **Phase 8**: Command Center dashboard, Top 10 priorities, Daily briefing, Email detail panel, feedback loop.
- **Phase 9**: Hybrid AI search & chat with citations, Task & Reminder manager, browser notifications, PWA.
- **Phase 10**: Incremental History API sync, Pub/Sub webhook, polling fallback, rate limiting, audit logs, privacy & account deletion.
- **Phase 11**: Comprehensive unit/integration/E2E/accessibility test suite, Dockerfile, docker-compose, deployment & troubleshooting docs.
