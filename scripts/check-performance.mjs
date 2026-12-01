import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "@playwright/test";

function resolveChromePath() {
  if (process.env.CHROME_PATH && existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }
  const playwrightChrome = chromium.executablePath();
  if (existsSync(playwrightChrome)) {
    return playwrightChrome;
  }
  for (const candidate of [
    "/usr/bin/chromium-browser",
    "/usr/bin/chromium",
    "/usr/bin/google-chrome",
  ]) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

const chromePath = resolveChromePath();
const lhciBin = resolve(process.cwd(), "node_modules/@lhci/cli/src/cli.js");

const result = spawnSync(process.execPath, [lhciBin, "autorun", "--config=./lighthouserc.json"], {
  stdio: "inherit",
  env: {
    ...process.env,
    WRANGLER_SEND_METRICS: "false",
    ...(chromePath ? { CHROME_PATH: chromePath } : {}),
  },
});

process.exit(result.status ?? 1);
