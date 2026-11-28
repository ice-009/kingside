import { defineWorkspaceConfig } from "../../test/vitest.shared.ts";

export default defineWorkspaceConfig({
  name: "@kingside/api",
  environment: "node",
  // The placeholder's `import.meta.main` start-up branch is not exercised by unit
  // tests. Lower these as real server code lands (#79) and cover it properly.
  thresholds: { lines: 60, statements: 60, branches: 50 },
});
