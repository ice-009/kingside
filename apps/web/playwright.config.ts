import { defineConfig, devices } from "@playwright/test";

// End-to-end tests drive a real browser against the PRODUCTION build served by
// `vite preview` (not the dev server): that is the artefact users get, with
// hashed chunks, minified code and the real response headers. Build first
// (`pnpm e2e` at the repo root does it through Turborepo).
const PORT = 4173;
const { CI, E2E_ALL_BROWSERS } = process.env;
const isCI = Boolean(CI);
// Firefox and WebKit are opt-in (`E2E_ALL_BROWSERS=1`), so PRs stay fast; see learning note 0023.
const allBrowsers = Boolean(E2E_ALL_BROWSERS);

export default defineConfig({
  testDir: "./e2e",
  // Each test gets a fresh browser context, so tests share nothing and can run in parallel.
  fullyParallel: true,
  forbidOnly: isCI,
  // One retry in CI only: a pass-on-retry is reported as "flaky", never silently green.
  retries: isCI ? 1 : 0,
  ...(isCI ? { workers: 2 } : {}),
  reporter: isCI
    ? [["github"], ["html", { open: "never" }], ["list"]]
    : [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    // Traces are recorded only when a test is retried, then kept for the failed attempt.
    trace: "on-first-retry",
    video: "retain-on-failure",
  },
  projects: [
    {
      name: "desktop-chromium",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } },
    },
    // Chromium with phone emulation (viewport, touch, mobile UA): installs reliably on
    // ubuntu-latest with one browser download. Real WebKit is the opt-in project below.
    { name: "phone-chromium", use: { ...devices["Pixel 7"] } },
    ...(allBrowsers
      ? [
          { name: "desktop-firefox", use: { ...devices["Desktop Firefox"] } },
          { name: "phone-webkit", use: { ...devices["iPhone 15"] } },
        ]
      : []),
  ],
  webServer: {
    command: `pnpm exec vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !isCI,
    timeout: 60_000,
  },
});
