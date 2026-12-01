import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildCourses } from "./build";

const currentDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(currentDir, "../../..");

const args = new Set(process.argv.slice(2));
const checkOnly = args.has("--check");

const result = await buildCourses({
  contentDir: resolve(repoRoot, "content"),
  publicOutDir: resolve(repoRoot, "apps/web/public/content"),
  privateOutDir: resolve(repoRoot, ".generated/private-grading"),
  playgroundOutDir: resolve(repoRoot, "apps/playground/public"),
  checkOnly,
});

const verb = checkOnly ? "Validated" : "Built";
console.log(
  `${verb} ${String(result.catalog.courses.length)} course(s), ${String(result.lessonFiles.length)} lesson(s), ${String(result.privateBundles.length)} private grading bundle(s).`,
);
