import { defineConfig } from "vitest/config";

// The shared helpers are code too, so they get tested like any package.
export default defineConfig({
  test: { name: "test-helpers", include: ["*.test.ts"] },
});
