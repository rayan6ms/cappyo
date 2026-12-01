import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(scriptDir, "..");
const wranglerCli = resolve(repoRoot, "node_modules/wrangler/bin/wrangler.js");

const CF_FREE_MAX_STATIC_ASSET_BYTES = 25 * 1024 * 1024; // 25 MiB Cloudflare Workers Static Assets per-file limit
const CF_FREE_MAX_STATIC_ASSET_COUNT = 20_000;
const CF_FREE_MAX_WORKER_GZIP_BYTES = 3 * 1024 * 1024; // 3 MiB Cloudflare Workers Free compressed script limit
const PUBLIC_INITIAL_BUDGET_GZIP_BYTES = 100 * 1024; // 100 KiB compressed initial route JS+CSS budget

function walkFiles(dir) {
  const results = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results;
}

function formatKiB(bytes) {
  return `${(bytes / 1024).toFixed(2)} KiB`;
}

function formatMiB(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

function measureAssetDir(label, dir) {
  assert.equal(existsSync(dir), true, `Missing build output directory: ${dir}`);
  const files = walkFiles(dir);
  let totalRaw = 0;
  let largestFile = "";
  let largestBytes = 0;
  for (const file of files) {
    const size = statSync(file).size;
    totalRaw += size;
    if (size > largestBytes) {
      largestBytes = size;
      largestFile = relative(dir, file);
    }
    assert.ok(
      size <= CF_FREE_MAX_STATIC_ASSET_BYTES,
      `${label} asset ${file} (${formatMiB(size)}) exceeds Cloudflare Free 25 MiB single-file limit`,
    );
  }
  assert.ok(
    files.length <= CF_FREE_MAX_STATIC_ASSET_COUNT,
    `${label} asset count (${files.length}) exceeds Cloudflare Free 20,000 file limit`,
  );
  return { fileCount: files.length, totalRaw, largestFile, largestBytes };
}

function measureInitialShell(webDistDir) {
  const indexHtml = readFileSync(join(webDistDir, "index.html"), "utf8");
  const entryRefs = [...indexHtml.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map(
    (m) => m[1] ?? "",
  );
  assert.ok(
    entryRefs.length >= 2,
    `Expected JS+CSS entry refs in index.html, got ${entryRefs.join(", ")}`,
  );

  let rawTotal = 0;
  let gzipTotal = 0;
  const breakdown = [];
  for (const ref of entryRefs) {
    const buf = readFileSync(join(webDistDir, ref.slice(1)));
    const gz = gzipSync(buf, { level: 9 }).length;
    rawTotal += buf.length;
    gzipTotal += gz;
    breakdown.push({ file: ref, raw: buf.length, gz });
  }

  assert.ok(
    gzipTotal < PUBLIC_INITIAL_BUDGET_GZIP_BYTES,
    `Initial public shell (${formatKiB(gzipTotal)} gz) exceeds 100 KiB budget`,
  );
  return { rawTotal, gzipTotal, breakdown };
}

function checkPrivateBoundary(distDir) {
  const files = walkFiles(distDir);
  for (const file of files) {
    assert.ok(
      !file.includes("private-grading"),
      `Private grading asset leaked into public output: ${file}`,
    );
  }
}

function dryRunWorker(label, configPath) {
  const out = execFileSync(
    process.execPath,
    [wranglerCli, "deploy", "--dry-run", "-c", configPath],
    {
      cwd: repoRoot,
      env: { ...process.env, CI: "true" },
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  const match = out.match(
    /Total Upload:\s+([\d.]+)\s+(KiB|MiB)\s+\/\s+gzip:\s+([\d.]+)\s+(KiB|MiB)/i,
  );
  assert.ok(match, `Could not parse Wrangler dry-run upload size for ${label}:\n${out}`);
  const gzVal = Number(match[3]);
  const gzUnit = match[4].toLowerCase();
  const gzBytes = gzUnit === "mib" ? gzVal * 1024 * 1024 : gzVal * 1024;
  assert.ok(
    gzBytes <= CF_FREE_MAX_WORKER_GZIP_BYTES,
    `${label} Worker compressed size (${match[3]} ${match[4]}) exceeds Cloudflare Free 3 MiB limit`,
  );
  return {
    rawText: `${match[1]} ${match[2]}`,
    gzipText: `${match[3]} ${match[4]}`,
    gzBytes,
  };
}

const webDistDir = resolve(repoRoot, "apps/web/dist");
const playgroundDistDir = resolve(repoRoot, "apps/playground/dist");

const webAssets = measureAssetDir("apps/web/dist", webDistDir);
const playgroundAssets = measureAssetDir("apps/playground/dist", playgroundDistDir);
const shell = measureInitialShell(webDistDir);
checkPrivateBoundary(webDistDir);
checkPrivateBoundary(playgroundDistDir);

const gatewayDryRun = dryRunWorker("cappyo-gateway", "apps/gateway/wrangler.jsonc");
const playgroundDryRun = dryRunWorker("cappyo-playground", "apps/playground/wrangler.jsonc");
const apiDryRun = dryRunWorker("cappyo-api", "workers/api/wrangler.jsonc");

console.log("=== Cloudflare Free Budget Report ===");
console.log(
  `Initial public shell: ${formatKiB(shell.gzipTotal)} gz (${formatKiB(shell.rawTotal)} raw) — budget < 100.00 KiB gz`,
);
for (const item of shell.breakdown) {
  console.log(`  - ${item.file}: ${formatKiB(item.gz)} gz (${formatKiB(item.raw)} raw)`);
}
console.log(
  `Web static assets: ${webAssets.fileCount} files, ${formatMiB(webAssets.totalRaw)} total, largest=${webAssets.largestFile} (${formatKiB(webAssets.largestBytes)} <= 25 MiB cap)`,
);
console.log(
  `Playground static assets: ${playgroundAssets.fileCount} files, ${formatMiB(playgroundAssets.totalRaw)} total, largest=${playgroundAssets.largestFile} (${formatMiB(playgroundAssets.largestBytes)} <= 25 MiB cap)`,
);
console.log(
  `Worker dry-run (cappyo-gateway): ${gatewayDryRun.rawText} / gzip ${gatewayDryRun.gzipText} (<= 3 MiB Free limit)`,
);
console.log(
  `Worker dry-run (cappyo-playground): ${playgroundDryRun.rawText} / gzip ${playgroundDryRun.gzipText} (<= 3 MiB Free limit)`,
);
console.log(
  `Worker dry-run (cappyo-api Rust/WASM): ${apiDryRun.rawText} / gzip ${apiDryRun.gzipText} (<= 3 MiB Free limit)`,
);
console.log("All Cloudflare Free budget and deploy dry-run checks passed.");
