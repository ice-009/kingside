import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./fixtures.ts";

// axe runs in page JavaScript and its rules do not depend on the engine, so one browser is
// enough (and Firefox crashes while axe walks a phone-sized page, which is not our bug).
test.skip(({ browserName }) => browserName !== "chromium", "axe results are engine-independent");

const paths = ["/", "/review", "/database", "/openings", "/players/42", "/games/42", "/missing"];

// Smoke level: axe finds roughly a third of WCAG problems (landmarks, names, contrast, ARIA
// misuse). It does not replace a keyboard and screen-reader pass.
for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`axe, ${colorScheme} theme`, () => {
    test.use({ colorScheme });

    for (const path of paths) {
      test(`${path} has no detectable violations`, async ({ page }) => {
        await page.goto(path);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        const { violations } = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
          .analyze();
        expect(
          violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length} nodes)`),
          "axe violations",
        ).toEqual([]);
      });
    }
  });
}

test("the open More sheet has no detectable violations (phone)", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "More" }).click();
  await expect(page.getByRole("dialog", { name: "More" })).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map((v) => v.id)).toEqual([]);
});
