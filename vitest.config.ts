import { defineConfig } from "vitest/config";

// Root entry point: `pnpm vitest` runs every project below in one watch session.
// Each folder with its own vitest.config.ts is a project. For CI and caching,
// use `pnpm test` (turbo runs `vitest run` inside each package instead).
export default defineConfig({
  test: { projects: ["packages/*", "apps/*", "test", "scripts"] },
});
