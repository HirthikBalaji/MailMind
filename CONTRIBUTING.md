# Contributing to MailMind

Thank you for contributing to MailMind!

## Local Setup

1. Ensure PostgreSQL 16+ and Redis 7+ are running locally.
2. Copy the environment template:
   ```bash
   cp .env.example .env
   ```
3. Install dependencies and apply database migrations:
   ```bash
   npm install
   npx prisma generate
   npx prisma migrate dev
   ```
4. Start the web app and background worker:
   ```bash
   npm run dev:all
   ```

## Commit Guidelines

We follow [Conventional Commits](https://www.conventionalcommits.org/):
- `feat(scope): ...` for new features
- `fix(scope): ...` for bug fixes
- `security(scope): ...` for security hardening
- `docs(scope): ...` for documentation updates
- `test(scope): ...` for automated test additions
- `ci(scope): ...` for CI/CD and deployment updates
- `chore(scope): ...` for maintenance and tooling

## Pull Request Checklist

Before opening a pull request, verify:
- [ ] `npm run typecheck` passes with zero errors
- [ ] `npm run lint` passes with zero warnings or errors
- [ ] `npm test` passes (mock external Gmail / NVIDIA NIM boundaries)
- [ ] `npm run build` and `npm run worker:build` succeed
- [ ] No secrets, `.env` files, or real email payloads are committed
