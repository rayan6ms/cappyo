import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const rewriteRoot = resolve(scriptDir, "..");
const apiDir = resolve(rewriteRoot, "workers/api");
const openapiPath = resolve(rewriteRoot, "openapi/cappyo-api.openapi.json");
const schemaOutPath = resolve(rewriteRoot, "apps/web/src/api/schema.d.ts");
const openapiTsBin = resolve(rewriteRoot, "node_modules/.bin/openapi-typescript");
const oxfmtBin = resolve(rewriteRoot, "node_modules/.bin/oxfmt");

const checkOnly = process.argv.includes("--check");

function generateInto(targetOpenapi, targetSchema) {
  execFileSync("cargo", ["run", "--quiet", "--bin", "export-openapi", "--", targetOpenapi], {
    cwd: apiDir,
    stdio: "inherit",
  });
  execFileSync(openapiTsBin, [targetOpenapi, "-o", targetSchema], {
    cwd: rewriteRoot,
    stdio: "pipe",
  });
  execFileSync(oxfmtBin, ["--write", targetOpenapi, targetSchema], {
    cwd: rewriteRoot,
    stdio: "pipe",
  });
}

if (!checkOnly) {
  generateInto(openapiPath, schemaOutPath);
  console.log("Generated OpenAPI spec and TypeScript client schema.");
  process.exit(0);
}

const tempDir = mkdtempSync(resolve(tmpdir(), "cappyo-openapi-check-"));
try {
  const tempOpenapi = resolve(tempDir, "cappyo-api.openapi.json");
  const tempSchema = resolve(tempDir, "schema.d.ts");
  generateInto(tempOpenapi, tempSchema);

  const expectedOpenapi = readFileSync(tempOpenapi, "utf8");
  const actualOpenapi = readFileSync(openapiPath, "utf8");
  if (actualOpenapi !== expectedOpenapi) {
    console.error(
      "OpenAPI specification is out of date with workers/api. Run `bun run api:generate`.",
    );
    process.exit(1);
  }

  const expectedSchema = readFileSync(tempSchema, "utf8");
  const actualSchema = readFileSync(schemaOutPath, "utf8");
  if (actualSchema !== expectedSchema) {
    console.error(
      "Generated TypeScript API schema is out of date with openapi/cappyo-api.openapi.json. Run `bun run api:generate`.",
    );
    process.exit(1);
  }

  console.log("OpenAPI spec and generated TypeScript schema are up to date.");
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
