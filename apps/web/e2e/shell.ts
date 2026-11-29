import type { Locator, Page } from "@playwright/test";

/** Breakpoints from packages/ui (48em and 75em at 16px): the e2e tests sit just either side. */
export const WIDTHS = {
  desktop: { width: 1280, height: 800 },
  tablet: { width: 900, height: 800 },
  phone: { width: 390, height: 844 },
} as const;

/** The navigation landmark, whatever shape (sidebar, rail or tab bar) the viewport gets. */
export class Shell {
  readonly page: Page;
  readonly nav: Locator;
  readonly main: Locator;

  constructor(page: Page) {
    this.page = page;
    this.nav = page.getByRole("navigation", { name: "Main" });
    this.main = page.getByRole("main");
  }

  link(name: string): Locator {
    return this.nav.getByRole("link", { name, exact: true });
  }

  /** Which of the three navigation shapes is drawn (`data-nav` on the shell root). */
  layout(): Locator {
    return this.page.locator(".ks-shell");
  }
}
