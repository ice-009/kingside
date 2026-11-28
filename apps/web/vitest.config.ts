import { mergeConfig } from "vitest/config";
import { defineWorkspaceConfig } from "../../test/vitest.shared.ts";

export default mergeConfig(
  defineWorkspaceConfig({ name: "@kingside/web", environment: "happy-dom" }),
  { resolve: { tsconfigPaths: true } },
);
