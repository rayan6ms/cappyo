import { cpSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const playgroundRoot = resolve(scriptDir, "..");
const distDir = resolve(playgroundRoot, "dist");
const pyodideSrcDir = resolve(playgroundRoot, "node_modules/pyodide");
const pyodideOutDir = resolve(distDir, "pyodide/314.0.8");

const PYODIDE_CORE_FILES = [
  "pyodide.mjs",
  "pyodide.asm.mjs",
  "pyodide.asm.wasm",
  "python_stdlib.zip",
  "pyodide-lock.json",
];

mkdirSync(distDir, { recursive: true });
mkdirSync(pyodideOutDir, { recursive: true });

const buildOutputs = await Promise.all([
  Bun.build({
    entrypoints: [resolve(playgroundRoot, "src/sandbox.ts")],
    outdir: distDir,
    naming: "sandbox.js",
    target: "browser",
    minify: true,
  }),
  Bun.build({
    entrypoints: [resolve(playgroundRoot, "src/python-bridge.ts")],
    outdir: distDir,
    naming: "python-bridge.js",
    target: "browser",
    minify: true,
  }),
  Bun.build({
    entrypoints: [resolve(playgroundRoot, "src/python.worker.ts")],
    outdir: distDir,
    naming: "python.worker.js",
    target: "browser",
    minify: true,
  }),
]);

for (const result of buildOutputs) {
  if (!result.success) {
    for (const log of result.logs) {
      console.error(log);
    }
    process.exit(1);
  }
}

cpSync(resolve(playgroundRoot, "public"), distDir, { recursive: true });

for (const fileName of PYODIDE_CORE_FILES) {
  cpSync(resolve(pyodideSrcDir, fileName), resolve(pyodideOutDir, fileName));
}

console.log(
  `Built playground assets (sandbox.js, python-bridge.js, python.worker.js + ${String(PYODIDE_CORE_FILES.length)} Pyodide 314.0.8 runtime files).`,
);
