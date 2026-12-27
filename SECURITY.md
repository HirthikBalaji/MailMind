# Security Policy

## Reporting a Vulnerability

We take security and personal email privacy seriously. If you discover a security vulnerability in MailMind, **please do not open a public GitHub issue**.

Instead, report it privately via GitHub Security Advisories (`Security -> Advisories -> Report a vulnerability`) or contact the maintainer directly via GitHub (`@HirthikBalaji`).

Please include:
- A clear description of the vulnerability and potential impact.
- Steps to reproduce or a minimal proof of concept.
- Affected files or endpoints, if known.

We aim to acknowledge reports within 48 hours and coordinate remediation before public disclosure.

## Security Design Principles

- **Read-Only Gmail Access**: Requests `https://www.googleapis.com/auth/gmail.readonly` only. Never sends, modifies, or deletes user emails.
- **Encryption at Rest**: OAuth tokens are encrypted using AES-256-GCM (`TOKEN_ENCRYPTION_KEY`) prior to PostgreSQL storage.
- **Session & CSRF Protection**: Sessions use `HttpOnly`, `SameSite=Lax`, HMAC-SHA256 signed cookies (`SESSION_SECRET`) paired with Origin and double-submit CSRF verification on state-changing routes.
- **Prompt Injection Defense**: Untrusted email payloads are wrapped in structural delimiters and strictly validated via Zod schemas.
- **Sanitized HTML**: Email HTML is sanitized server-side (`sanitize-html`) with `<script>`, event handlers, `<iframe>`, and remote images stripped by default.
