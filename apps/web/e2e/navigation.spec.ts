import { expect, test } from "./fixtures.ts";
import { Shell, WIDTHS } from "./shell.ts";

const desktopTablet = [
  { name: "desktop", size: WIDTHS.desktop, nav: "sidebar" },
  { name: "tablet", size: WIDTHS.tablet, nav: "rail" },
] as const;

for (const { name, size, nav } of desktopTablet) {
  test(`${name}: ${nav} navigation reaches every destination`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto("/");
    const shell = new Shell(page);
    await expect(shell.layout()).toHaveAttribute("data-nav", nav);

    for (const [label, heading] of [
      ["Review", "Game review"],
      ["Database", "Database"],
      ["Openings", "Openings"],
      ["Home", "Home"],
    ] as const) {
      await shell.link(label).click();
      await expect(shell.main.getByRole("heading", { level: 1, name: heading })).toBeVisible();
      await expect(shell.link(label)).toHaveAttribute("aria-current", "page");
    }
  });
}

test("phone: tab bar, with Openings behind the More sheet", async ({ page }) => {
  await page.setViewportSize(WIDTHS.phone);
  await page.goto("/");
  const shell = new Shell(page);
  await expect(shell.layout()).toHaveAttribute("data-nav", "tabbar");
  await expect(shell.nav.getByRole("link")).toHaveText(["Home", "Review", "Database"]);

  await shell.link("Database").click();
  await expect(page).toHaveURL(/\/database$/);
  await expect(shell.link("Database")).toHaveAttribute("aria-current", "page");

  const more = shell.nav.getByRole("button", { name: "More" });
  await more.click();
  const sheet = page.getByRole("dialog", { name: "More" });
  await expect(sheet).toBeVisible();
  await sheet.getByRole("link", { name: "Openings" }).click();

  await expect(page).toHaveURL(/\/openings$/);
  await expect(shell.main.getByRole("heading", { level: 1, name: "Openings" })).toBeVisible();
  // Navigating closes the sheet and highlights the More tab as the owner of the page.
  await expect(sheet).toBeHidden();
  await expect(more).toHaveAttribute("data-active", "true");
});

test("phone: Escape closes the More sheet and returns focus to its button", async ({ page }) => {
  await page.setViewportSize(WIDTHS.phone);
  await page.goto("/");
  const more = new Shell(page).nav.getByRole("button", { name: "More" });
  await more.click();
  const sheet = page.getByRole("dialog", { name: "More" });
  await expect(sheet).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(more).toBeFocused();
});

test("resizing across a breakpoint swaps the navigation but keeps the route", async ({ page }) => {
  await page.setViewportSize(WIDTHS.desktop);
  await page.goto("/database");
  const shell = new Shell(page);
  await expect(shell.layout()).toHaveAttribute("data-nav", "sidebar");
  await page.setViewportSize(WIDTHS.phone);
  await expect(shell.layout()).toHaveAttribute("data-nav", "tabbar");
  await expect(page).toHaveURL(/\/database$/);
  await expect(shell.link("Database")).toHaveAttribute("aria-current", "page");
});

test("browser Back and Forward follow client-side navigation", async ({ page }) => {
  await page.setViewportSize(WIDTHS.desktop);
  await page.goto("/");
  const shell = new Shell(page);
  // Wait for each navigation to land: a click that interrupts a pending lazy-route load
  // makes the router replace instead of push, which would be a test race, not an app bug.
  await shell.link("Review").click();
  await expect(page).toHaveURL(/\/review$/);
  await shell.link("Database").click();
  await expect(page).toHaveURL(/\/database$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/review$/);
  await page.goForward();
  await expect(page).toHaveURL(/\/database$/);
});
