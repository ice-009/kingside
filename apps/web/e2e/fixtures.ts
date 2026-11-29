import { test as base, expect } from "@playwright/test";

/**
 * Every test fails if the page logged a console error or threw an uncaught exception.
 * The guard is an `auto` fixture, so a test cannot forget to opt in.
 */
export const test = base.extend<{
  consoleGuard: undefined;
  /** Console errors a test expects on purpose (for example after aborting requests). */
  allowedConsoleErrors: RegExp[];
}>({
  allowedConsoleErrors: [[], { option: true }],
  consoleGuard: [
    async ({ page, allowedConsoleErrors }, use) => {
      const problems: string[] = [];
      page.on("console", (message) => {
        if (
          message.type() === "error" &&
          !allowedConsoleErrors.some((re) => re.test(message.text()))
        )
          problems.push(`console.error: ${message.text()}`);
      });
      page.on("pageerror", (error) => problems.push(`uncaught: ${error.message}`));
      await use(undefined);
      expect(problems, "browser console must stay clean").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
