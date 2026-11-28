import { beforeEach, describe, expect, it } from "vitest";
import {
  applyThemePreference,
  parseThemePreference,
  readThemePreference,
  THEME_STORAGE_KEY,
  themeInitScript,
} from "./theme-init.ts";

const html = () => document.documentElement;

beforeEach(() => {
  html().removeAttribute("data-theme");
  localStorage.clear();
});

describe("theme preference", () => {
  it("falls back to system for anything unknown", () => {
    expect(parseThemePreference("dark")).toBe("dark");
    expect(parseThemePreference("light")).toBe("light");
    expect(parseThemePreference("sepia")).toBe("system");
    expect(parseThemePreference(null)).toBe("system");
  });

  it("switches without a reload and persists", () => {
    applyThemePreference("dark", html(), localStorage);
    expect(html().getAttribute("data-theme")).toBe("dark");
    expect(readThemePreference(localStorage)).toBe("dark");
    applyThemePreference("system", html(), localStorage);
    expect(html().hasAttribute("data-theme")).toBe(false);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
  });

  it("survives storage that throws", () => {
    const broken = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    };
    expect(readThemePreference(broken)).toBe("system");
    applyThemePreference("light", html(), broken);
    expect(html().getAttribute("data-theme")).toBe("light");
  });
});

describe("themeInitScript (runs in <head> before first paint)", () => {
  const run = () => new Function(themeInitScript)();

  it("applies a saved explicit theme", () => {
    localStorage.setItem(THEME_STORAGE_KEY, "dark");
    run();
    expect(html().getAttribute("data-theme")).toBe("dark");
  });

  it("leaves the attribute off for system, missing or junk values", () => {
    run();
    expect(html().hasAttribute("data-theme")).toBe(false);
    localStorage.setItem(THEME_STORAGE_KEY, "junk");
    run();
    expect(html().hasAttribute("data-theme")).toBe(false);
  });
});
