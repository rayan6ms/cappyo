# Cappyo D1 Migrations

This directory holds reviewed Cloudflare D1 migrations for Cappyo, strictly separated from static course fixtures (`content/courses/**/fixtures/`).

## Database ownership

- `identity/migrations/` — Bound as `IDENTITY_DB` exclusively on the public TypeScript gateway/auth Worker (`apps/gateway`, Better Auth + Google OAuth).
- `learning/migrations/` — Bound as `LEARNING_DB` exclusively on the private Rust API Worker (`workers/api`, `cappyo-api`).
