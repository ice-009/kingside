import { defineConfig } from "vitest/config";

// The repo-level scripts (licence check, workspace check, ...) have no package of
// their own, so Turborepo never runs them. `pnpm test:scripts` and the CI
// `workspace` job run this project directly.
export default defineConfig({
  root: import.meta.dirname,
  test: { name: "scripts", include: ["*.test.ts"] },
});
