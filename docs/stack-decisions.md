# Cappyo — Architecture & Stack Decisions

Updated: 2026-12-01

## Current foundation

- **Workspace layout:** Bun workspace at repository root (`apps/web`, `apps/gateway`, `apps/playground`, `packages/content-build`); private Rust API Worker in `workers/api`; OpenAPI 3.1 spec in `openapi/cappyo-api.openapi.json`; authored courses in `content/courses/`; reviewed D1 migrations in `db/identity/` and `db/learning/`. Exact dependency pins live in `package.json`, `bun.lock`, and `workers/api/Cargo.lock`.
- **Web app (`@cappyo/web`):** Solid 2 (`@solidjs/web`), Solid Router 2 (`createRouter`), Vite 8, Tailwind CSS v4, Vercel UI SDK (`@ui-sdk/solid` beta), `idb` (separate `cappyo-guest` vs account-scoped `cappyo-accounts` IndexedDB stores), lazy CodeMirror 6 language extensions (JS, SQL, HTML, CSS, Python), on-demand QuickJS & `sql.js` Web Workers, lazy isolated HTML/CSS preview (`HtmlPreviewFrame.tsx`, `domRunner.ts`), strictly on-demand isolated Python runner (`pyodideRunner.ts`), lazy typed OpenAPI client (`openapi-fetch`), and lazy `better-auth/client` with in-memory 5-minute API tokens.
- **Isolated playground Worker (`@cappyo/playground`, `cappyo-playground`):** Dedicated Cloudflare Workers Static Assets app on a separate origin (`http://127.0.0.1:8791` locally; `VITE_PLAYGROUND_ORIGIN` in production, `D-007`), serving:
  - HTML/CSS sandbox (`/sandbox.html`, `/css-eval.html`, `/sandbox.js`, `/courses/html/fixtures/*`) with `PLAYGROUND_CSP` (`connect-src 'none'`, `script-src 'self'`, `frame-src 'self'`, `form-action 'none'`).
  - Python bridge & Pyodide `314.0.8` Web Worker (`/python-bridge.html`, `/python.worker.js`, self-hosted `/pyodide/314.0.8/*`, ~6.06 MiB gz total, `immutable`) with `PYTHON_BRIDGE_CSP` (`connect-src 'none'; worker-src 'self'`) and `PYTHON_WORKER_CSP` (`script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'`), `Referrer-Policy: no-referrer`, `CORP: same-origin`, and blocked `/api/*`.
- **Public gateway & identity Worker (`@cappyo/gateway`):** Better Auth + Google OAuth on `IDENTITY_DB`, Workers Static Assets (`run_worker_first: ["/api/*"]`, SPA fallback), service binding `API_SERVICE` → `cappyo-api`, `64 KiB` POST body cap before D1, public API allowlist, session-gated `POST /api/auth/api-token` (300 s HS256 JWT), live-session `POST /api/auth/delete-account` + Cron Trigger (`*/15 * * * *`), Fetch Metadata cross-site block, untrusted `x-cappyo-*` stripping, and blocked `/api/internal/*`.
- **Private Rust API Worker (`workers/api`, `cappyo-api`, `workers_dev: false`, `preview_urls: false`):** Axum + `workers-rs` + `utoipa` on `LEARNING_DB`, public `/api/v1/*` routes, internal maintenance/deletion routes, and `export-openapi`.
- **Content build (`@cappyo/content-build`):** Valibot + Shiki + Marked; exports `/types`, `/dom`, `/css`; builds 5 courses / 145 lessons / 580 practice exercises (JavaScript, SQL, HTML, CSS, Python) + fixtures into `apps/web/public/content/` (and mirrors fixtures into `apps/playground/public/courses/`), keeping private grading bundles in `.generated/private-grading/`.
- **Quality & CI:** Oxlint (`--type-aware`), Oxfmt, `bun check` + `tsrs --fast`, Knip ([knip.json](../knip.json)), `bun audit`, `cargo-audit`, Vitest, Playwright + axe, and Lighthouse CI ([lighthouserc.json](../lighthouserc.json)); workflows in [verify.yml](../.github/workflows/verify.yml), [browser-checks.yml](../.github/workflows/browser-checks.yml), and [dependency-audit.yml](../.github/workflows/dependency-audit.yml).

## Run and verify

Prerequisites: Bun `1.4.5`; Node.js `>=22.12.0` (Wrangler, Playwright, LHCI); Rust stable (`wasm32-unknown-unknown`, `worker-build@0.9.0`, `cargo-nextest`, `cargo-audit@0.23.0`); Chromium. Run from repository root:

- Install & build: `bun install --frozen-lockfile` (`minimumReleaseAge = 259200` in `bunfig.toml`) · `bun run build`
- Dev: `bun run dev` · `bun run dev:playground` · `bun run dev:stack` · `bun run d1:migrate:local` · `bun run api:generate` · `bun run preview:assets`
- Checks: `bun run verify` · `bun run types:fast` · `bun run check:budget` · `bun run test:e2e` · `bun run test:routing` · `bun run check:performance` · `bun run audit` · `bun run audit:rust`
- Rust (`workers/api/`): `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo nextest run --cargo-quiet --status-level fail --final-status-level fail`, `cargo check --lib --target wasm32-unknown-unknown`
- Deploy (once `D-006`/`D-007` secrets & D1 IDs are configured): `bun run d1:migrate:remote`, `bun run deploy:api`, `bun run deploy:playground`, `VITE_PLAYGROUND_ORIGIN=https://<playground-host> bun run deploy:gateway`

Verified baseline (2026-12-01): `verify` (0 warnings/errors, 47/47 Vitest), `types:fast`, Rust checks, `bun audit` (0 vulns), `cargo audit` (0 vulns; 1 reviewed transitive warning `RUSTSEC-2026-0543` on `chrono@0.4.45`), `check:budget` (initial shell **73.25 KiB gz** `< 100 KiB`; web max `672.15 KiB <= 25 MiB`; playground max `9.15 MiB <= 25 MiB`; dry-run Workers: gateway **329.14 KiB gz**, api **248.48 KiB gz**, playground **0.98 KiB gz** `<= 3 MiB`), `test:e2e` (20/20 Playwright + axe), `test:routing`, `check:performance` (`/` 100/100 Perf/A11y CLS 0.000; lessons 99/100), and fresh-checkout clone install/build/startup.

## Project brief & profile snapshot

- **Outcome:** Open web programming platform in Brazilian Portuguese (`pt-BR`) with short lessons, worked examples, immediate feedback, and resumable progress on **Cloudflare Free ($0)**. Guest practice stays usable when account APIs are unavailable. Retain MIT license and UTFPR author attribution.
- **Profile:** `performance-first-web-stack` (rev `3cea7ab85546ad51288982152e40159b02fabda2`, snapshot `2026-12-01`, unmodified) — [core](stack/AGENTS.md) and [references](stack/references/).

## Decisions

- **D-001 (Web shell & UI):** Solid 2, Solid Router 2, Vite 8, Tailwind CSS v4, `@ui-sdk/solid` (`0.1.0-beta.19`, `optimizeDeps.exclude: ["@ui-sdk/core"]`, `@layer ui-sdk;` before Tailwind), native controls for simple inputs, Kobalte 2 only when needed, lazy CodeMirror 6. _Departure:_ SPA on Workers Static Assets instead of SSR for $0 asset-first guest delivery (mitigated by 73.25 KiB gz shell + SPA fallback).
- **D-002 (Hosting, API & identity):** Workers Static Assets (`run_worker_first: ["/api/*"]`), TypeScript Better Auth + Google OAuth gateway (`IDENTITY_DB`), private Rust/Axum Worker via service binding (`LEARNING_DB`), `utoipa` + OpenAPI client. _Departure:_ Cloudflare Workers + D1 instead of regional VM + PostgreSQL for $0 budget (mitigated by asset-first delivery, atomic D1 batches, and 64 KiB pre-D1 body cap).
- **D-003 (Toolchain & quality):** Bun (`--frozen-lockfile`, `bun audit`), Oxlint (`--type-aware`), Oxfmt, `bun check` + `tsrs --fast`, Knip, Node.js for Wrangler, `cargo-audit`, Playwright + axe, and Lighthouse CI.
- **D-004 (Content & browser runtimes):** Static Valibot + Shiki catalogs/lessons separated from private grading bundles; `idb` storage; on-demand QuickJS & `sql.js` Web Workers; isolated playground origin with per-route CSP for HTML/CSS preview and Pyodide Web Worker.
- **D-005 (Browser support):** Current major desktop/mobile browsers, WCAG 2.2 AA, Baseline Widely Available defaults with fallbacks (`light-dark()`, `<meta name="text-scale">`).
- **D-006 (Production domain & Google OAuth — deferred):** Supply launch hostname, legal URLs, D1 IDs, and `.env.example` secrets via `wrangler secret put` before live OAuth testing. Local dev and guest lessons work independently.
- **D-007 (Production playground origin — partially resolved):** Runs locally on `http://127.0.0.1:8791` with fail-closed same-origin rejection; provision `playground.<launch-domain>`, deploy `apps/playground`, and set `VITE_PLAYGROUND_ORIGIN` for production builds.
- **D-008 (WebMCP agent actions — deferred):** Do not expose `createAgent`/WebMCP tools without an explicit product decision and authorization policy.
- **D-009 (Deferred features):** PWA offline packs, additional locales, adaptive review, and post-MVP gamification (streaks, daily quests, achievements, weekly leagues) stay out of core scope until scheduled.
