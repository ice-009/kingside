import { expect, test } from "./fixtures.ts";

// Computed `background-color` of <body> for the two themes (--color-surface-page in tokens.css).
const LIGHT = "rgb(255, 255, 255)";
const DARK = "rgb(13, 17, 23)";

const bodyBackground = (page: import("@playwright/test").Page) =>
  page.evaluate(() => getComputedStyle(document.body).backgroundColor);

for (const [scheme, expected] of [
  ["light", LIGHT],
  ["dark", DARK],
] as const) {
  test.describe(`prefers-color-scheme: ${scheme}`, () => {
    test.use({ colorScheme: scheme });

    test("the app follows the OS setting", async ({ page }) => {
      await page.goto("/");
      await expect(page.getByRole("main")).toBeVisible();
      expect(await bodyBackground(page)).toBe(expected);
    });

    test.describe("without JavaScript", () => {
      // Aborted script requests are logged by the browser as failed loads; that is the point.
      test.use({ allowedConsoleErrors: [/Failed to load resource/] });
      test("is painted before any JavaScript runs (no flash)", async ({ page }) => {
        // Abort every script: whatever the page looks like now comes from HTML + CSS alone,
        // i.e. what the browser paints before React hydrates.
        await page.route("**/*.js", (route) => route.abort());
        await page.goto("/");
        await expect(page.locator("#root")).toBeEmpty();
        expect(await bodyBackground(page)).toBe(expected);
      });
    });
  });
}

test.describe("a saved theme beats the OS setting", () => {
  test.use({ colorScheme: "dark", allowedConsoleErrors: [/Failed to load resource/] });

  test("the inline script sets data-theme before first paint, without the bundle", async ({
    page,
  }) => {
    await page.addInitScript(() => localStorage.setItem("kingside-theme", "light"));
    await page.route("**/*.js", (route) => route.abort());
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    expect(await bodyBackground(page)).toBe(LIGHT);
  });
});
