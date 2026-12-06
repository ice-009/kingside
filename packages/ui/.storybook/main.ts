import type { StorybookConfig } from "@storybook/react-vite";

// Storybook is a separate small app that mounts our components one state at a time.
// It reuses this package's own Vite + React setup: no extra bundler config here.
const config: StorybookConfig = {
  framework: "@storybook/react-vite",
  // Stories sit next to the component they document; MDX pages are prose with live widgets.
  stories: ["../src/**/*.stories.@(ts|tsx)", "../src/**/*.mdx"],
  addons: [
    "@storybook/addon-docs", // autodocs pages and MDX
    "@storybook/addon-a11y", // axe-core checks per story (and in the story tests)
    "@storybook/addon-vitest", // run every story as a Vitest browser test
  ],
  // Props tables come from the default "react-docgen" (reads types and TSDoc statically).
  // "react-docgen-typescript" would load the TypeScript compiler API, which TypeScript 7's
  // native compiler does not offer, so it crashes at startup.
  core: { disableTelemetry: true },
};

export default config;
