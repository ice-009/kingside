import { fileURLToPath } from "node:url";
import { storybookTest } from "@storybook/addon-vitest/vitest-plugin";
import react from "@vitejs/plugin-react";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

const dirname = fileURLToPath(new URL(".", import.meta.url));

// Story tests: every story becomes a Vitest test that mounts the story in a real Chromium
// (Playwright), runs its `play` function and then axe. The addon loads .storybook/preview.tsx
// itself, so a story behaves here exactly as it does in the Storybook UI. Kept apart from vitest.config.ts,
// which runs the fast happy-dom unit tests, so `pnpm test` needs no browser.
export default defineConfig({
  plugins: [react(), storybookTest({ configDir: `${dirname}.storybook` })],
  test: {
    name: "@kingside/ui:stories",
    browser: {
      enabled: true,
      headless: true,
      provider: playwright(),
      instances: [{ browser: "chromium" }],
    },
  },
});
