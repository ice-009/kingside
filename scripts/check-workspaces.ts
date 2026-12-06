// Asserts that every workspace in the planned layout exists with the expected
// package name. Runs in CI so a renamed or deleted package fails loudly.
import { readFileSync } from "node:fs";

const expected: Record<string, string> = {
  "apps/web": "@kingside/web",
  "apps/api": "@kingside/api",
  "apps/desktop": "@kingside/desktop",
  "apps/mobile": "@kingside/mobile",
  "packages/chess-core": "@kingside/chess-core",
  "packages/engine": "@kingside/engine",
  "packages/review": "@kingside/review",
  "packages/ui": "@kingside/ui",
  "packages/api-client": "@kingside/api-client",
  "packages/platform": "@kingside/platform",
  "packages/tsconfig": "@kingside/tsconfig",
};

const root = new URL("../", import.meta.url);
const problems: string[] = [];

for (const [dir, name] of Object.entries(expected)) {
  let manifest: { name?: unknown };
  try {
    manifest = JSON.parse(readFileSync(new URL(`${dir}/package.json`, root), "utf8"));
  } catch {
    problems.push(`${dir}: missing package.json`);
    continue;
  }
  if (manifest.name !== name) {
    problems.push(`${dir}: expected name ${name}, found ${String(manifest.name)}`);
  }
}

if (problems.length > 0) {
  console.error(`Workspace layout check failed:\n  ${problems.join("\n  ")}`);
  process.exit(1);
}
console.log(`Workspace layout OK (${Object.keys(expected).length} workspaces).`);
