# Cappyo D1 Application Migrations

This directory holds reviewed Cloudflare D1 migrations authored specifically for the rewrite, strictly separated from static course fixtures (`rewrite/content/courses/**/fixtures/`) and from legacy Supabase migrations.

## Databases

- `identity/migrations/` — Bound as `IDENTITY_DB` exclusively on the public TypeScript gateway/auth Worker (`rewrite/apps/gateway`, Better Auth + Google OAuth).
- `learning/migrations/` — Bound as `LEARNING_DB` exclusively on the private Rust API Worker (`rewrite/workers/api`, `cappyo-api`).
