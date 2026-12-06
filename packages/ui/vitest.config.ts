import { defineWorkspaceConfig } from "../../test/vitest.shared.ts";

export default defineWorkspaceConfig({
  name: "@kingside/ui",
  environment: "happy-dom",
  // Stories are exercised by the browser-mode story tests (vitest.stories.config.ts), not
  // by these unit tests, so they must not count as uncovered code here.
  coverageExclude: ["src/**/*.stories.tsx", "src/tokens/TokenTables.tsx"],
});
