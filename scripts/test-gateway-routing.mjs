import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHmac } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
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

const TEST_BETTER_AUTH_SECRET = "local-better-auth-test-secret-with-at-least-32-chars";
const TEST_API_TOKEN_SECRET = "local-api-token-signing-secret-with-at-least-32-chars";
const TEST_GOOGLE_CLIENT_ID = "local-test-google-client-id";
const TEST_GOOGLE_CLIENT_SECRET = "local-test-google-client-secret";

function signBetterAuthCookie(token, secret) {
  const sig = createHmac("sha256", secret).update(token).digest("base64");
  return encodeURIComponent(`${token}.${sig}`);
}

function signHs256Jwt(payload, secret) {
  const headerB64 = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sigB64 = createHmac("sha256", secret)
    .update(`${headerB64}.${payloadB64}`)
    .digest("base64url");
  return `${headerB64}.${payloadB64}.${sigB64}`;
}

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
  // 1. Apply BOTH separate D1 migrations (IDENTITY_DB + LEARNING_DB)
  execFileSync(
    process.execPath,
    [
      wranglerCli,
      "d1",
      "migrations",
      "apply",
      "IDENTITY_DB",
      "--local",
      "-c",
      "apps/gateway/wrangler.jsonc",
      "--persist-to",
      persistDir,
    ],
    {
      cwd: rewriteRoot,
      env: { ...process.env, CI: "true" },
      stdio: ["ignore", "inherit", "inherit"],
    },
  );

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

  // Seed one active session and one expired session in IDENTITY_DB for Better Auth verification
  const nowIso = new Date().toISOString();
  const futureIso = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  const pastIso = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const activeSessionToken = "active-session-token-1234567890";
  const expiredSessionToken = "expired-session-token-1234567890";
  const deleteSessionToken = "delete-session-token-1234567890";

  const seedSqlPath = resolve(persistDir, "seed-identity.sql");
  writeFileSync(
    seedSqlPath,
    `
INSERT INTO user (id, name, email, emailVerified, image, createdAt, updatedAt)
VALUES
  ('learner-1', 'Ana Teste', 'ana@example.com', 1, NULL, '${nowIso}', '${nowIso}'),
  ('learner-delete-me', 'Bruno Delete', 'bruno@example.com', 1, NULL, '${nowIso}', '${nowIso}');

INSERT INTO session (id, expiresAt, token, createdAt, updatedAt, ipAddress, userAgent, userId)
VALUES
  ('sess-active-1', '${futureIso}', '${activeSessionToken}', '${nowIso}', '${nowIso}', '127.0.0.1', 'cappyo-test', 'learner-1'),
  ('sess-expired-1', '${pastIso}', '${expiredSessionToken}', '${nowIso}', '${nowIso}', '127.0.0.1', 'cappyo-test', 'learner-1'),
  ('sess-delete-1', '${futureIso}', '${deleteSessionToken}', '${nowIso}', '${nowIso}', '127.0.0.1', 'cappyo-test', 'learner-delete-me');
`,
  );

  execFileSync(
    process.execPath,
    [
      wranglerCli,
      "d1",
      "execute",
      "IDENTITY_DB",
      "--local",
      "-c",
      "apps/gateway/wrangler.jsonc",
      "--persist-to",
      persistDir,
      "--file",
      seedSqlPath,
    ],
    {
      cwd: rewriteRoot,
      env: { ...process.env, CI: "true" },
      stdio: ["ignore", "inherit", "inherit"],
    },
  );

  // Build the Rust API Worker once so the temporary test config can bind the exact built shim
  execFileSync("worker-build", ["--release"], {
    cwd: resolve(rewriteRoot, "workers/api"),
    stdio: "inherit",
  });

  const envFilePath = resolve(persistDir, "test.env");
  writeFileSync(
    envFilePath,
    [
      `BETTER_AUTH_SECRET=${TEST_BETTER_AUTH_SECRET}`,
      `API_TOKEN_SIGNING_SECRET=${TEST_API_TOKEN_SECRET}`,
      `BETTER_AUTH_URL=http://127.0.0.1:8791`,
      `GOOGLE_CLIENT_ID=${TEST_GOOGLE_CLIENT_ID}`,
      `GOOGLE_CLIENT_SECRET=${TEST_GOOGLE_CLIENT_SECRET}`,
    ].join("\n") + "\n",
  );

  // Ephemeral secondary config in tmpdir injects the test signing secret into cappyo-api without touching repo files
  const tempApiConfigPath = resolve(persistDir, "api.wrangler.json");
  writeFileSync(
    tempApiConfigPath,
    JSON.stringify(
      {
        name: "cappyo-api",
        main: resolve(rewriteRoot, "workers/api/build/worker/shim.mjs"),
        compatibility_date: "2026-12-01",
        workers_dev: false,
        preview_urls: false,
        vars: {
          API_TOKEN_SIGNING_SECRET: TEST_API_TOKEN_SECRET,
        },
        d1_databases: [
          {
            binding: "LEARNING_DB",
            database_name: "cappyo-learning-local",
            database_id: "00000000-0000-0000-0000-000000000001",
            migrations_dir: resolve(rewriteRoot, "db/learning/migrations"),
          },
        ],
      },
      null,
      2,
    ),
  );

  // 2. Start public gateway (Better Auth + IDENTITY_DB) + private Rust API Worker (LEARNING_DB)
  const fullStack = startWrangler(
    [
      "-c",
      "apps/gateway/wrangler.jsonc",
      "-c",
      tempApiConfigPath,
      "--persist-to",
      persistDir,
      "--env-file",
      envFilePath,
    ],
    8791,
  );

  try {
    await fullStack.ready;
    const base = "http://127.0.0.1:8791";

    // Asset-first shell & direct SPA routes
    for (const route of [
      "/",
      "/cursos/css",
      "/cursos/css/licoes/css-fundamentos-01",
      "/cursos/html",
      "/cursos/html/licoes/html-fundamentos-01",
      "/cursos/javascript/licoes/js-fundamentos-01",
      "/cursos/python",
      "/cursos/python/licoes/py-fundamentos-01",
      "/cursos/sql/licoes/sql-intro-01",
      "/conta",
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
      ["css", "html", "javascript", "python", "sql"],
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
    assert.equal(healthRes.headers.get("x-content-type-options"), "nosniff");
    assert.equal(healthRes.headers.get("cross-origin-resource-policy"), "same-origin");
    const health = await healthRes.json();
    assert.equal(health.status, "ok");
    assert.equal(health.service, "cappyo-api");
    assert.equal(health.apiVersion, "v1");
    assert.equal(health.d1Ready, true);
    assert.deepEqual(health.presentTables, EXPECTED_TABLES);
    assert.deepEqual(health.missingTables, []);

    // Route & method boundaries
    const postHealth = await fetch(`${base}/api/v1/health`, { method: "POST" });
    assert.equal(postHealth.status, 405);
    assert.equal((await postHealth.json()).code, "method_not_allowed");

    const blockedInternalApi = await fetch(`${base}/api/internal/maintenance/status`);
    assert.equal(blockedInternalApi.status, 404);
    assert.equal((await blockedInternalApi.json()).code, "route_not_found");

    const directInternalPath = await fetch(`${base}/internal/maintenance/status`);
    assert.equal(directInternalPath.status, 200);
    assert.match(directInternalPath.headers.get("content-type") ?? "", /text\/html/);

    const unknownApi = await fetch(`${base}/api/v1/unknown`);
    assert.equal(unknownApi.status, 404);
    assert.equal((await unknownApi.json()).code, "route_not_found");

    // Better Auth provider discovery & Google OAuth redirect URI on app origin
    const providersRes = await fetch(`${base}/api/auth/providers`);
    assert.equal(providersRes.status, 200);
    assert.deepEqual(await providersRes.json(), {
      authConfigured: true,
      googleEnabled: true,
      apiTokenConfigured: true,
    });

    const googleInitRes = await fetch(`${base}/api/auth/sign-in/social`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: base,
      },
      body: JSON.stringify({ provider: "google", callbackURL: "/conta" }),
    });
    assert.equal(googleInitRes.status, 200);
    const googleInitBody = await googleInitRes.json();
    assert.equal(typeof googleInitBody.url, "string");
    const oauthUrl = new URL(googleInitBody.url);
    assert.equal(oauthUrl.hostname, "accounts.google.com");
    assert.equal(oauthUrl.searchParams.get("redirect_uri"), `${base}/api/auth/callback/google`);

    // Denied requests to Rust /api/v1/me (missing, spoofed header, tampered JWT, expired JWT)
    const unauthMe = await fetch(`${base}/api/v1/me`, {
      headers: { "x-cappyo-verified-user": "learner-1" },
    });
    assert.equal(unauthMe.status, 401);
    assert.equal((await unauthMe.json()).code, "missing_auth_token");

    const invalidMe = await fetch(`${base}/api/v1/me`, {
      headers: { authorization: "Bearer invalid.jwt.value" },
    });
    assert.equal(invalidMe.status, 401);
    assert.equal((await invalidMe.json()).code, "invalid_auth_token");

    const nowSec = Math.floor(Date.now() / 1000);
    const expiredJwt = signHs256Jwt(
      {
        iss: "cappyo-auth",
        aud: "cappyo-api",
        sub: "learner-1",
        sid: "sess-active-1",
        iat: nowSec - 360,
        exp: nowSec - 60,
      },
      TEST_API_TOKEN_SECRET,
    );
    const expiredMe = await fetch(`${base}/api/v1/me`, {
      headers: { authorization: `Bearer ${expiredJwt}` },
    });
    assert.equal(expiredMe.status, 401);
    assert.equal((await expiredMe.json()).code, "expired_auth_token");

    // Cross-site Fetch Metadata defense on token minting
    const activeCookieHeader = `better-auth.session_token=${signBetterAuthCookie(activeSessionToken, TEST_BETTER_AUTH_SECRET)}`;
    const crossSiteTokenRes = await fetch(`${base}/api/auth/api-token`, {
      method: "POST",
      headers: {
        cookie: activeCookieHeader,
        "sec-fetch-site": "cross-site",
      },
    });
    assert.equal(crossSiteTokenRes.status, 403);
    assert.equal((await crossSiteTokenRes.json()).code, "cross_site_forbidden");

    // Expired Better Auth session is rejected at get-session and cannot mint an API token
    const expiredCookieHeader = `better-auth.session_token=${signBetterAuthCookie(expiredSessionToken, TEST_BETTER_AUTH_SECRET)}`;
    const expiredSessionRes = await fetch(`${base}/api/auth/get-session`, {
      headers: { cookie: expiredCookieHeader },
    });
    assert.equal(expiredSessionRes.status, 200);
    assert.equal(await expiredSessionRes.json(), null);

    const expiredTokenMintRes = await fetch(`${base}/api/auth/api-token`, {
      method: "POST",
      headers: { cookie: expiredCookieHeader },
    });
    assert.equal(expiredTokenMintRes.status, 401);
    assert.equal((await expiredTokenMintRes.json()).code, "session_required");

    // Active Better Auth session mints 5-minute signed JWT and authorizes Rust /api/v1/me
    const activeSessionRes = await fetch(`${base}/api/auth/get-session`, {
      headers: { cookie: activeCookieHeader },
    });
    assert.equal(activeSessionRes.status, 200);
    const activeSessionBody = await activeSessionRes.json();
    assert.equal(activeSessionBody.user.id, "learner-1");
    assert.equal(activeSessionBody.session.id, "sess-active-1");

    const mintedRes = await fetch(`${base}/api/auth/api-token`, {
      method: "POST",
      headers: {
        cookie: activeCookieHeader,
        "sec-fetch-site": "same-origin",
      },
    });
    assert.equal(mintedRes.status, 200);
    assert.equal(mintedRes.headers.get("cache-control"), "no-store");
    const minted = await mintedRes.json();
    assert.equal(minted.expiresInSeconds, 300);
    assert.equal(minted.user.id, "learner-1");

    const allowedMe = await fetch(`${base}/api/v1/me`, {
      headers: { authorization: `Bearer ${minted.token}` },
    });
    assert.equal(allowedMe.status, 200);
    const meBody = await allowedMe.json();
    assert.equal(meBody.userId, "learner-1");
    assert.equal(meBody.sessionId, "sess-active-1");
    assert.equal(meBody.email, "ana@example.com");
    assert.equal(meBody.name, "Ana Teste");

    // Gateway body-size cap rejects oversized POST before hitting Rust/D1
    const oversizedSync = await fetch(`${base}/api/v1/progress/sync`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${minted.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ operations: [], pad: "a".repeat(70_000) }),
    });
    assert.equal(oversizedSync.status, 413);
    assert.equal((await oversizedSync.json()).code, "payload_too_large");

    // Explicit guest import keeps imported progress personal and awards 0 verified XP
    const importRes = await fetch(`${base}/api/v1/progress/import-guest`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${minted.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        lessons: [
          {
            courseId: "sql",
            lessonId: "sql-intro-01",
            lessonVersion: 1,
            completedExerciseIds: ["sql-intro-01-choice"],
            lastExerciseIndex: 1,
            totalExercises: 4,
          },
        ],
      }),
    });
    assert.equal(importRes.status, 200);
    const importBody = await importRes.json();
    assert.equal(importBody.importedCount, 1);
    assert.equal(importBody.verifiedXpAwarded, 0);
    assert.equal(importBody.verifiedXpTotal, 0);
    assert.equal(importBody.lessons[0].progressSource, "imported_guest");
    assert.equal(importBody.lessons[0].verifiedCompleted, false);

    // Two-device monotonic merge & separate revision-checked resume position
    const deviceASync = await fetch(`${base}/api/v1/progress/sync`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${minted.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        operations: [
          {
            courseId: "javascript",
            lessonId: "js-fundamentos-01",
            lessonVersion: 1,
            completedExerciseIds: ["js-fundamentos-01-choice"],
            lastExerciseIndex: 1,
            totalExercises: 4,
          },
        ],
        resumeUpdate: {
          courseId: "javascript",
          lessonId: "js-fundamentos-01",
          exerciseIndex: 1,
          expectedRevision: 0,
        },
      }),
    });
    assert.equal(deviceASync.status, 200);
    const deviceABody = await deviceASync.json();
    assert.equal(deviceABody.resumeConflict, false);
    assert.equal(deviceABody.resume.revision, 1);
    assert.equal(deviceABody.resume.courseId, "javascript");

    const staleDeviceBSync = await fetch(`${base}/api/v1/progress/sync`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${minted.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        operations: [
          {
            courseId: "javascript",
            lessonId: "js-fundamentos-01",
            lessonVersion: 1,
            completedExerciseIds: ["js-fundamentos-01-text"],
            lastExerciseIndex: 0,
            totalExercises: 4,
          },
        ],
        resumeUpdate: {
          courseId: "sql",
          lessonId: "sql-intro-01",
          exerciseIndex: 0,
          expectedRevision: 0,
        },
      }),
    });
    assert.equal(staleDeviceBSync.status, 200);
    const deviceBBody = await staleDeviceBSync.json();
    assert.equal(deviceBBody.resumeConflict, true);
    assert.equal(deviceBBody.resume.revision, 1);
    assert.equal(deviceBBody.resume.courseId, "javascript");
    const mergedJsLesson = deviceBBody.lessons.find(
      (item) => item.lessonId === "js-fundamentos-01",
    );
    assert.deepEqual(mergedJsLesson.completedExerciseIds, [
      "js-fundamentos-01-choice",
      "js-fundamentos-01-text",
    ]);

    // Public static lesson asset must NOT leak private server-checkpoint answers
    const jsLessonRes = await fetch(
      `${base}/content/courses/javascript/lessons/js-fundamentos-01.v1.json`,
    );
    assert.equal(jsLessonRes.status, 200);
    const jsLessonDoc = await jsLessonRes.json();
    const publicCheckpoint = jsLessonDoc.exercises.find(
      (ex) => ex.id === "js-fundamentos-01-checkpoint",
    );
    assert.equal(publicCheckpoint.gradingScope, "server-checkpoint");
    assert.equal(publicCheckpoint.version, 2);
    assert.equal(publicCheckpoint.practiceCheck, undefined);
    assert.equal(publicCheckpoint.workedSolution, undefined);

    // Server-verified checkpoint: unauthenticated denied, retired v1 -> 409, wrong -> 0 XP, conflict -> 409,
    // concurrent different submissionIds -> XP awarded ONCE, identical retry -> replayed original result
    const unauthCp = await fetch(`${base}/api/v1/checkpoints/submit`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        submissionId: "cp-unauth",
        courseId: "javascript",
        lessonId: "js-fundamentos-01",
        exerciseId: "js-fundamentos-01-checkpoint",
        exerciseVersion: 2,
        answer: "b",
      }),
    });
    assert.equal(unauthCp.status, 401);

    const retiredCp = await fetch(`${base}/api/v1/checkpoints/submit`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${minted.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        submissionId: "cp-retired-v1",
        courseId: "javascript",
        lessonId: "js-fundamentos-01",
        exerciseId: "js-fundamentos-01-checkpoint",
        exerciseVersion: 1,
        answer: "b",
      }),
    });
    assert.equal(retiredCp.status, 409);
    assert.equal((await retiredCp.json()).code, "exercise_version_retired");

    const wrongCp = await fetch(`${base}/api/v1/checkpoints/submit`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${minted.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        submissionId: "cp-wrong-1",
        courseId: "javascript",
        lessonId: "js-fundamentos-01",
        exerciseId: "js-fundamentos-01-checkpoint",
        exerciseVersion: 2,
        answer: "a",
      }),
    });
    assert.equal(wrongCp.status, 200);
    const wrongCpBody = await wrongCp.json();
    assert.equal(wrongCpBody.passed, false);
    assert.equal(wrongCpBody.xpAwarded, 0);
    assert.equal(wrongCpBody.verifiedXpTotal, 0);

    const conflictCp = await fetch(`${base}/api/v1/checkpoints/submit`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${minted.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        submissionId: "cp-wrong-1",
        courseId: "javascript",
        lessonId: "js-fundamentos-01",
        exerciseId: "js-fundamentos-01-checkpoint",
        exerciseVersion: 2,
        answer: "b",
      }),
    });
    assert.equal(conflictCp.status, 409);
    assert.equal((await conflictCp.json()).code, "submission_id_conflict");

    // Concurrent passing submissions with DIFFERENT submissionIds: atomic D1 batch awards XP ONCE
    const [raceResA, raceResB] = await Promise.all([
      fetch(`${base}/api/v1/checkpoints/submit`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${minted.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          submissionId: "cp-race-a",
          courseId: "javascript",
          lessonId: "js-fundamentos-01",
          exerciseId: "js-fundamentos-01-checkpoint",
          exerciseVersion: 2,
          answer: "b",
        }),
      }),
      fetch(`${base}/api/v1/checkpoints/submit`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${minted.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          submissionId: "cp-race-b",
          courseId: "javascript",
          lessonId: "js-fundamentos-01",
          exerciseId: "js-fundamentos-01-checkpoint",
          exerciseVersion: 2,
          answer: "b",
        }),
      }),
    ]);
    assert.equal(raceResA.status, 200);
    assert.equal(raceResB.status, 200);
    const raceBodyA = await raceResA.json();
    const raceBodyB = await raceResB.json();
    assert.equal(raceBodyA.passed, true);
    assert.equal(raceBodyB.passed, true);
    assert.equal(raceBodyA.xpAwarded + raceBodyB.xpAwarded, 25);
    assert.equal(raceBodyA.verifiedXpTotal, 25);
    assert.equal(raceBodyB.verifiedXpTotal, 25);

    // Concurrent identical submissions with the SAME submissionId (repeat solve -> 0 new XP)
    const [sameRes1, sameRes2] = await Promise.all([
      fetch(`${base}/api/v1/checkpoints/submit`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${minted.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          submissionId: "cp-same-concurrent",
          courseId: "javascript",
          lessonId: "js-fundamentos-01",
          exerciseId: "js-fundamentos-01-checkpoint",
          exerciseVersion: 2,
          answer: "b",
        }),
      }),
      fetch(`${base}/api/v1/checkpoints/submit`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${minted.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          submissionId: "cp-same-concurrent",
          courseId: "javascript",
          lessonId: "js-fundamentos-01",
          exerciseId: "js-fundamentos-01-checkpoint",
          exerciseVersion: 2,
          answer: "b",
        }),
      }),
    ]);
    assert.equal(sameRes1.status, 200);
    assert.equal(sameRes2.status, 200);
    const sameBody1 = await sameRes1.json();
    const sameBody2 = await sameRes2.json();
    assert.equal(sameBody1.xpAwarded, 0);
    assert.equal(sameBody2.xpAwarded, 0);
    assert.equal(sameBody1.verifiedXpTotal, 25);
    assert.equal(sameBody2.verifiedXpTotal, 25);

    // Identical retry of cp-race-a replays its recorded result without awarding new XP
    const replayWinner = await fetch(`${base}/api/v1/checkpoints/submit`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${minted.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        submissionId: "cp-race-a",
        courseId: "javascript",
        lessonId: "js-fundamentos-01",
        exerciseId: "js-fundamentos-01-checkpoint",
        exerciseVersion: 2,
        answer: "b",
      }),
    });
    assert.equal(replayWinner.status, 200);
    const replayWinnerBody = await replayWinner.json();
    assert.equal(replayWinnerBody.replayed, true);
    assert.equal(replayWinnerBody.xpAwarded, raceBodyA.xpAwarded);
    assert.equal(replayWinnerBody.verifiedXpTotal, 25);

    // GET /api/v1/progress confirms verifiedCompleted=true on js-fundamentos-01, false on imported sql-intro-01, and 25 XP total
    const postCpProgress = await fetch(`${base}/api/v1/progress`, {
      headers: { authorization: `Bearer ${minted.token}` },
    });
    assert.equal(postCpProgress.status, 200);
    const postCpSnapshot = await postCpProgress.json();
    assert.equal(postCpSnapshot.verifiedXpTotal, 25);
    assert.equal(
      postCpSnapshot.lessons.find((item) => item.lessonId === "js-fundamentos-01")
        .verifiedCompleted,
      true,
    );
    assert.equal(
      postCpSnapshot.lessons.find((item) => item.lessonId === "sql-intro-01").verifiedCompleted,
      false,
    );

    // Account deletion lifecycle: requires live Better Auth session, cleans both DBs, rejects racing saves
    const deleteCookieHeader = `better-auth.session_token=${signBetterAuthCookie(deleteSessionToken, TEST_BETTER_AUTH_SECRET)}`;
    const deleteMintRes = await fetch(`${base}/api/auth/api-token`, {
      method: "POST",
      headers: { cookie: deleteCookieHeader, "sec-fetch-site": "same-origin" },
    });
    assert.equal(deleteMintRes.status, 200);
    const deleteMinted = await deleteMintRes.json();

    // Seed some progress for learner-delete-me before deletion
    const preDeleteSync = await fetch(`${base}/api/v1/progress/sync`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${deleteMinted.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        operations: [
          {
            courseId: "sql",
            lessonId: "sql-intro-01",
            lessonVersion: 1,
            completedExerciseIds: ["sql-intro-01-choice"],
            lastExerciseIndex: 1,
            totalExercises: 4,
          },
        ],
        resumeUpdate: null,
      }),
    });
    assert.equal(preDeleteSync.status, 200);

    // Bearer token alone (without live session cookie) cannot delete account
    const unauthDeleteRes = await fetch(`${base}/api/auth/delete-account`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${deleteMinted.token}`,
        "sec-fetch-site": "same-origin",
      },
    });
    assert.equal(unauthDeleteRes.status, 401);
    assert.equal((await unauthDeleteRes.json()).code, "session_required");

    // Live session cookie initiates and completes dual-DB account deletion
    const deleteRes = await fetch(`${base}/api/auth/delete-account`, {
      method: "POST",
      headers: {
        cookie: deleteCookieHeader,
        "sec-fetch-site": "same-origin",
      },
    });
    assert.equal(deleteRes.status, 200);
    const deleteBody = await deleteRes.json();
    assert.equal(deleteBody.deleted, true);
    assert.equal(deleteBody.status, "completed");

    // Session cookie is immediately revoked and can no longer mint tokens
    const deletedSessionCheck = await fetch(`${base}/api/auth/api-token`, {
      method: "POST",
      headers: { cookie: deleteCookieHeader, "sec-fetch-site": "same-origin" },
    });
    assert.equal(deletedSessionCheck.status, 401);

    // Progress save racing with deletion using the still-unexpired 5-minute token is rejected (410)
    const racingSaveRes = await fetch(`${base}/api/v1/progress/sync`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${deleteMinted.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        operations: [
          {
            courseId: "sql",
            lessonId: "sql-intro-01",
            lessonVersion: 1,
            completedExerciseIds: ["sql-intro-01-text"],
            lastExerciseIndex: 2,
            totalExercises: 4,
          },
        ],
        resumeUpdate: null,
      }),
    });
    assert.equal(racingSaveRes.status, 410);
    assert.equal((await racingSaveRes.json()).code, "account_deleting");

    const racingReadRes = await fetch(`${base}/api/v1/progress`, {
      headers: { authorization: `Bearer ${deleteMinted.token}` },
    });
    assert.equal(racingReadRes.status, 410);
    assert.equal((await racingReadRes.json()).code, "account_deleting");

    // Sign-out revokes the Better Auth session so it can no longer mint API tokens
    const signOutRes = await fetch(`${base}/api/auth/sign-out`, {
      method: "POST",
      headers: {
        cookie: activeCookieHeader,
        origin: base,
      },
    });
    assert.equal(signOutRes.status, 200);

    const afterSignOutSession = await fetch(`${base}/api/auth/get-session`, {
      headers: { cookie: activeCookieHeader },
    });
    assert.equal(afterSignOutSession.status, 200);
    assert.equal(await afterSignOutSession.json(), null);

    const afterSignOutMint = await fetch(`${base}/api/auth/api-token`, {
      method: "POST",
      headers: { cookie: activeCookieHeader },
    });
    assert.equal(afterSignOutMint.status, 401);
    assert.equal((await afterSignOutMint.json()).code, "session_required");

    // Previously minted short-lived token remains valid for ordinary API reads until its 5-minute exp
    const existingTokenMe = await fetch(`${base}/api/v1/me`, {
      headers: { authorization: `Bearer ${minted.token}` },
    });
    assert.equal(existingTokenMe.status, 200);

    console.log(
      "Multi-Worker routing, separate D1 migrations, Better Auth + Google OAuth, signed JWT /api/v1/me, session expiry, and sign-out revocation assertions passed.",
    );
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
