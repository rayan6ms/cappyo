# Cappyo — Agent Instructions

Cappyo is an open web platform that teaches programming (JavaScript, SQL, HTML, CSS, and Python) through short lessons with immediate feedback. Keep all learner-facing copy in Brazilian Portuguese (`pt-BR`). Target **Cloudflare Free ($0 hosting budget)** and keep guest lessons fully usable when account APIs are unavailable.

## Architecture and Stack Continuity

Selected stack profile: **performance-first-web-stack**.

- Read the bundled [local stack core](docs/stack/AGENTS.md) for goals, defaults, invariants, and task-to-reference routing, then load only the references mapped to the current task. Resolve links relative to their owning file and skip duplicate reads already in context.
- Read the [architecture and decision record](docs/stack-decisions.md) for the current stack, commands, verification baselines, budgets, constraints, and deferred decisions (`D-001`–`D-009`). Preserve accepted project choices unless new requirements or evidence justify reopening the affected boundary.
- When updating course content under `content/courses/`, preserve stable course/lesson/exercise IDs, bump `version` on breaking exercise changes, and keep learner-facing practice checks aligned with each track's grading contract. Never leak `.generated/private-grading/` into public build outputs (`apps/web/dist/` or `apps/playground/dist/`).

## Companion Skills (Install on Demand Before Use)

If a task needs a companion skill that is not yet installed in your agent environment, install or locate it first using the bundled helper (requires Bun or Node.js 22+; supply your actual current agent ID — run `bun docs/stack/scripts/ensure-skill.mjs list` to see supported IDs and roles, and consult [agent-skills.md](docs/stack/references/agent-skills.md)):

```sh
bun docs/stack/scripts/ensure-skill.mjs <skill-id> --agent <current-agent-id>
```

Use these companions whenever applicable:

- **`modern-web-guidance` (required before HTML, CSS, or client-side JS work):** Ensure it is installed (or run `bunx modern-web-guidance@1.0.1 search/retrieve`), query the platform capability you are building, and verify your implementation against the retrieved guides.
- **`ui-sdk` (required for composed UI interactions):** Ensure `ui-sdk` is installed and read the adapter docs in `node_modules/@ui-sdk/solid/docs/`. Use `@ui-sdk/solid` component entry points, Tailwind CSS v4 for styling, native HTML controls for simple inputs, and Kobalte 2 only when a distinct primitive is needed. Do not expose `createAgent`/WebMCP actions without an explicit product decision (`D-008`).
- **`impeccable` / `frontend-design` / `security-audit`:** Install on demand via `ensure-skill.mjs` for substantial UI design (`impeccable`), focused visual tweaks (`frontend-design`), or security reviews (`security-audit`).

## Verification and Maintenance

- Check `package.json` and `docs/stack-decisions.md` before running commands, keep working directories relative to the repository root, and rerun affected checks after changes (`bun run build`, `bun run verify`, `bun run types:fast`, `bun run check:budget`, `bun run test:e2e`, `bun run test:routing`, `bun run check:performance`, and Rust checks in `workers/api/`).
- Keep `docs/stack-decisions.md` compact (target <= 1,000 words) and update resolved or superseded decisions in place, keeping selection state separate from installation and verification state. When work hits a deferred decision's trigger (`D-006`–`D-009`), confirm the missing product decision before dependent implementation while continuing independent work.
