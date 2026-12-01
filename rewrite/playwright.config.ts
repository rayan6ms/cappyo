import { existsSync } from "node:fs";
import { chromium, defineConfig } from "@playwright/test";

function resolveChromiumExecutable(): string | undefined {
  if (process.env["CHROME_PATH"] && existsSync(process.env["CHROME_PATH"])) {
    return process.env["CHROME_PATH"];
  }
  const bundled = chromium.executablePath();
  if (existsSync(bundled)) {
    return undefined;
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

const executablePath = resolveChromiumExecutable();

export default defineConfig({
  testDir: "./e2e",
  timeout: 45_000,
  fullyParallel: false,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:8789",
    trace: "retain-on-failure",
    launchOptions: executablePath ? { executablePath } : {},
  },
  webServer: [
    {
      command: "node ../../node_modules/wrangler/bin/wrangler.js dev --port 8789 --ip 127.0.0.1",
      cwd: "./apps/web",
      url: "http://127.0.0.1:8789/",
      reuseExistingServer: false,
      timeout: 30_000,
      env: {
        ...process.env,
        WRANGLER_SEND_METRICS: "false",
      },
    },
    {
      command:
        "node ../../node_modules/wrangler/bin/wrangler.js dev --port 8791 --ip 127.0.0.1 --inspector-port 9231",
      cwd: "./apps/playground",
      url: "http://127.0.0.1:8791/sandbox.html",
      reuseExistingServer: false,
      timeout: 30_000,
      env: {
        ...process.env,
        WRANGLER_SEND_METRICS: "false",
      },
    },
  ],
});
