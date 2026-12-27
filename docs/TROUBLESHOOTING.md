# MailMind Troubleshooting Guide

## 1. Google OAuth fails with `oauth_not_configured`
- **Cause**: `GOOGLE_CLIENT_ID` or `GOOGLE_CLIENT_SECRET` is empty in `.env`.
- **Fix**: Add valid Google Cloud OAuth Web Client credentials and ensure `GOOGLE_REDIRECT_URI` matches the Authorized Redirect URI in Google Cloud Console verbatim.

## 2. Google OAuth fails with `missing_gmail_scope`
- **Cause**: User unchecked the Gmail read-only permission checkbox on Google's granular consent screen.
- **Fix**: Click **Try again** on `/auth/error` and grant the `gmail.readonly` checkbox.

## 3. Sync stays in `DISCOVERING` or `ANALYZING`
- **Cause**: The dedicated background worker (`npm run worker` or Docker `worker` container) is not running or Redis is unreachable.
- **Fix**:
  - Verify Redis responds with `redis-cli ping` (`PONG`).
  - Start the worker: `npm run worker` (dev) or `docker compose up -d worker` (Docker).

## 4. Emails show `FAILED` processing status with `AINotConfiguredError`
- **Cause**: `NVIDIA_NIM_API_KEY` is missing or invalid.
- **Fix**: Set `NVIDIA_NIM_API_KEY` in `.env`, restart the web and worker processes, and test connectivity in **Settings -> AI Intelligence Engine -> Test model**.

## 5. `TOKEN_ENCRYPTION_KEY` startup error
- **Cause**: Key is not exactly 64 hex characters (32 bytes for AES-256-GCM).
- **Fix**: Run `openssl rand -hex 32` and update `TOKEN_ENCRYPTION_KEY`. Note that changing this key invalidates previously encrypted OAuth tokens (users will simply reauthenticate with Google).

## 6. Stale dashboard warning after long inactivity
- **Cause**: Gmail Pub/Sub webhook is not configured and polling interval elapsed while worker was offline.
- **Fix**: Click the **Sync** button in the top bar, and ensure the worker process stays active for automatic incremental polling.
