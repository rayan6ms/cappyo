import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildCourses } from "./build";

const currentDir = dirname(fileURLToPath(import.meta.url));
const rewriteRoot = resolve(currentDir, "../../..");

const args = new Set(process.argv.slice(2));
const checkOnly = args.has("--check");

const result = await buildCourses({
  contentDir: resolve(rewriteRoot, "content"),
  publicOutDir: resolve(rewriteRoot, "apps/web/public/content"),
  privateOutDir: resolve(rewriteRoot, ".generated/private-grading"),
  playgroundOutDir: resolve(rewriteRoot, "apps/playground/public"),
  checkOnly,
});

const verb = checkOnly ? "Validated" : "Built";
console.log(
  `${verb} ${String(result.catalog.courses.length)} course(s), ${String(result.lessonFiles.length)} lesson(s), ${String(result.privateBundles.length)} private grading bundle(s).`,
);
