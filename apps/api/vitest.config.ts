import { defineWorkspaceConfig } from "../../test/vitest.shared.ts";

export default defineWorkspaceConfig({
  name: "@kingside/api",
  environment: "node",
  // `main.ts` is the process entry point (signals, exit codes). Its logic lives in
  // tested modules, so it is excluded from coverage rather than faked.
  coverageExclude: ["src/main.ts", "src/test-helpers.ts", "src/index.ts"],
  thresholds: { lines: 90, statements: 90, functions: 90, branches: 70 },
});
