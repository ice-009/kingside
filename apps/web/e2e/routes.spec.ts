import { expect, test } from "./fixtures.ts";
import { Shell } from "./shell.ts";

const pages = [
  { path: "/", heading: "Home" },
  { path: "/review", heading: "Game review" },
  { path: "/database", heading: "Database" },
  { path: "/openings", heading: "Openings" },
  { path: "/players/42", heading: "Player 42" },
  { path: "/games/42", heading: "Game 42" },
  { path: "/no/such/page", heading: "Page not found" },
];

test.describe("every route renders from a cold load", () => {
  for (const { path, heading } of pages) {
    test(`${path} shows "${heading}"`, async ({ page }) => {
      await page.goto(path);
      const shell = new Shell(page);
      await expect(shell.main.getByRole("heading", { level: 1, name: heading })).toBeVisible();
      await expect(page).toHaveTitle("Kingside");
    });
  }
});

test("the document is served with the SPA fallback (deep link, not a 404)", async ({ page }) => {
  const response = await page.goto("/games/42");
  expect(response?.status()).toBe(200);
});
