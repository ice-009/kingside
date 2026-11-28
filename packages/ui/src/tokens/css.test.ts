import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { generateBoardTokensCss, generateTokensCss } from "./css.ts";
import { colorTokenNames } from "./theme.ts";

const committed = (name: string) => readFileSync(join(import.meta.dirname, "..", name), "utf8");

describe("generated CSS", () => {
  it("matches the committed tokens.css (run `pnpm --filter @kingside/ui generate:tokens`)", () => {
    expect(committed("tokens.css")).toBe(generateTokensCss());
  });

  it("matches the committed board-tokens.css", () => {
    expect(committed("board-tokens.css")).toBe(generateBoardTokensCss());
  });

  it("is a stable snapshot of the theme wiring", () => {
    const css = generateTokensCss();
    const structure = css
      .split("\n")
      .filter((line) => /^(@media|:root|\})/.test(line) || /^ {2}:root/.test(line));
    expect(structure).toMatchInlineSnapshot(`
      [
        ":root {",
        "}",
        "@media (prefers-color-scheme: dark) {",
        "  :root:not([data-theme="light"]) {",
        "}",
        ":root[data-theme="dark"] {",
        "}",
        "@media (prefers-reduced-motion: reduce) {",
        "  :root {",
        "}",
      ]
    `);
  });

  it("emits every colour token in the light default, system dark and explicit dark blocks", () => {
    const css = generateTokensCss();
    for (const name of colorTokenNames) {
      expect(css.match(new RegExp(`--color-${name}:`, "g"))).toHaveLength(3);
    }
  });

  it("keeps board tokens out of the UI stylesheet", () => {
    expect(generateTokensCss()).not.toContain("--board-");
    expect(generateBoardTokensCss()).not.toContain("--color-");
  });

  it("emits one opt-in class per board theme", () => {
    const css = generateBoardTokensCss();
    expect(css).toContain(".board-theme-green {");
    expect(css).toContain(".board-theme-blue {");
  });

  it("zeroes durations under prefers-reduced-motion", () => {
    expect(generateTokensCss()).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{\n {2}:root \{\n {4}--duration-fast: 0\.01ms;/,
    );
  });
});
