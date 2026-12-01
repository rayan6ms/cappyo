import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const rewriteRoot = resolve(scriptDir, "..");
const wranglerCli = resolve(rewriteRoot, "node_modules/wrangler/bin/wrangler.js");

const EXPECTED_TABLES = [
  "account_deletion_jobs",
  "learner_profiles",
  "lesson_progress",
  "submission_receipts",
  "xp_awards",
];

function startWrangler(args, port) {
  const child = spawn(
    process.execPath,
    [wranglerCli, "dev", ...args, "--port", String(port), "--ip", "127.0.0.1"],
    {
      cwd: rewriteRoot,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );

  let logs = "";
  const appendLog = (chunk) => {
    logs += chunk.toString();
    if (logs.length > 16000) {
      logs = logs.slice(-16000);
    }
  };
  child.stdout.on("data", appendLog);
  child.stderr.on("data", appendLog);

  const ready = new Promise((resolveReady, rejectReady) => {
    const readyPattern = new RegExp(`Ready on http://127\\.0\\.0\\.1:${String(port)}`);
    const timeout = setTimeout(() => {
      rejectReady(new Error(`Timed out waiting for Wrangler on :${String(port)}.\n${logs}`));
    }, 60000);

    const checkReady = () => {
      if (readyPattern.test(logs)) {
        clearTimeout(timeout);
        resolveReady();
      }
    };

    child.stdout.on("data", checkReady);
    child.stderr.on("data", checkReady);
    child.on("exit", (code) => {
      clearTimeout(timeout);
      rejectReady(
        new Error(`Wrangler exited early (${String(code)}) on :${String(port)}.\n${logs}`),
      );
    });
  });

  const stop = async () => {
    if (child.exitCode !== null) {
      return;
    }
    child.kill("SIGTERM");
    await new Promise((resolveStop) => {
      const killTimer = setTimeout(() => {
        child.kill("SIGKILL");
        resolveStop();
      }, 5000);
      child.once("exit", () => {
        clearTimeout(killTimer);
        resolveStop();
      });
    });
  };

  return { ready, stop, getLogs: () => logs };
}

const persistDir = mkdtempSync(resolve(tmpdir(), "cappyo-wrangler-routing-"));

try {
  // 1. Apply local D1 migration cleanly to the Rust API Worker's LEARNING_DB
  execFileSync(
    process.execPath,
    [
      wranglerCli,
      "d1",
      "migrations",
      "apply",
      "LEARNING_DB",
      "--local",
      "-c",
      "workers/api/wrangler.jsonc",
      "--persist-to",
      persistDir,
    ],
    {
      cwd: rewriteRoot,
      env: { ...process.env, CI: "true" },
      stdio: ["ignore", "inherit", "inherit"],
    },
  );

  // 2. Start public gateway + private Rust API Worker together via service binding
  const fullStack = startWrangler(
    [
      "-c",
      "apps/gateway/wrangler.jsonc",
      "-c",
      "workers/api/wrangler.jsonc",
      "--persist-to",
      persistDir,
    ],
    8791,
  );

  try {
    await fullStack.ready;
    const base = "http://127.0.0.1:8791";

    // Asset-first shell & direct SPA routes
    for (const route of [
      "/",
      "/cursos/javascript/licoes/js-fundamentos-01",
      "/cursos/sql/licoes/sql-intro-01",
      "/sobre",
    ]) {
      const res = await fetch(`${base}${route}`);
      assert.equal(res.status, 200, `Expected 200 for ${route}`);
      assert.match(
        res.headers.get("content-type") ?? "",
        /text\/html/,
        `Expected HTML for ${route}`,
      );
      const html = await res.text();
      assert.match(html, /id="app"/, `Expected app shell root on ${route}`);
    }

    // Static catalog JSON served asset-first
    const catalogRes = await fetch(`${base}/content/catalog.json`);
    assert.equal(catalogRes.status, 200);
    const catalog = await catalogRes.json();
    assert.deepEqual(
      catalog.courses.map((course) => course.id),
      ["javascript", "sql"],
    );

    // Public API routed through gateway -> API_SERVICE -> Rust/Axum -> local D1
    const healthRes = await fetch(`${base}/api/v1/health`, {
      headers: {
        "x-cappyo-internal": "1",
        "x-cappyo-verified-user": "spoofed",
      },
    });
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers.get("cache-control"), "no-store");
    const health = await healthRes.json();
    assert.equal(health.status, "ok");
    assert.equal(health.service, "cappyo-api");
    assert.equal(health.apiVersion, "v1");
    assert.equal(health.d1Ready, true);
    assert.deepEqual(health.presentTables, EXPECTED_TABLES);
    assert.deepEqual(health.missingTables, []);

    // Method boundary on allowlisted route
    const postHealth = await fetch(`${base}/api/v1/health`, { method: "POST" });
    assert.equal(postHealth.status, 405);
    assert.equal((await postHealth.json()).code, "method_not_allowed");

    // Internal routes must NOT be reachable through the public gateway
    const blockedInternalApi = await fetch(`${base}/api/internal/maintenance/status`);
    assert.equal(blockedInternalApi.status, 404);
    assert.equal((await blockedInternalApi.json()).code, "route_not_found");

    const directInternalPath = await fetch(`${base}/internal/maintenance/status`);
    assert.equal(directInternalPath.status, 200);
    assert.match(
      directInternalPath.headers.get("content-type") ?? "",
      /text\/html/,
      "Non-/api internal path must fall back to SPA HTML, never reaching Rust internal JSON handler",
    );

    // Auth boundary must stay isolated from Rust
    const authRes = await fetch(`${base}/api/auth/callback/google`);
    assert.equal(authRes.status, 501);
    assert.equal((await authRes.json()).code, "auth_not_configured");

    // Unknown /api/* route rejected cleanly
    const unknownApi = await fetch(`${base}/api/v1/unknown`);
    assert.equal(unknownApi.status, 404);
    assert.equal((await unknownApi.json()).code, "route_not_found");

    console.log("Multi-Worker local routing, D1 migration, and boundary assertions passed.");
  } finally {
    await fullStack.stop();
  }

  // 3. Prove guest asset delivery remains independent when the Rust API Worker is absent
  const assetsOnlyGateway = startWrangler(
    ["-c", "apps/gateway/wrangler.jsonc", "--persist-to", persistDir],
    8792,
  );

  try {
    await assetsOnlyGateway.ready;
    const base = "http://127.0.0.1:8792";

    const homeRes = await fetch(`${base}/`);
    assert.equal(homeRes.status, 200);
    assert.match(homeRes.headers.get("content-type") ?? "", /text\/html/);

    const catalogRes = await fetch(`${base}/content/catalog.json`);
    assert.equal(catalogRes.status, 200);

    const sqlLessonRes = await fetch(`${base}/cursos/sql/licoes/sql-intro-01`);
    assert.equal(sqlLessonRes.status, 200);

    const apiUnavailable = await fetch(`${base}/api/v1/health`);
    assert.equal(apiUnavailable.status, 503);

    console.log("Guest asset delivery verified independent of API availability.");
  } finally {
    await assetsOnlyGateway.stop();
  }
} finally {
  rmSync(persistDir, { recursive: true, force: true });
}
