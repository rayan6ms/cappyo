# D1 application migrations

Application database migrations live here separately from static course sources (`rewrite/content/`):

- `learning/migrations/` — Learning D1 database owned by the Rust API Worker (`learner_profiles`, `lesson_progress`, `submission_receipts`, `xp_awards`, `account_deletion_jobs`).
- `identity/migrations/` — Separate Better Auth identity D1 database.

Course lessons, fixtures, and practice checks are static Git-authored assets built by `@cappyo/content-build`, not rows in D1.
