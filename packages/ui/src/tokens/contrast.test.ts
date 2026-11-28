import { describe, expect, it } from "vitest";
import { boardThemes } from "./board.ts";
import { composite, contrastOf, contrastRatio, parseColor, relativeLuminance } from "./contrast.ts";
import { colorTokenNames, contrastPairs, minimumRatio, themes } from "./theme.ts";

describe("WCAG contrast maths", () => {
  it("matches the spec's anchor values", () => {
    expect(relativeLuminance([255, 255, 255])).toBeCloseTo(1, 5);
    expect(relativeLuminance([0, 0, 0])).toBe(0);
    expect(contrastRatio([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 5);
    expect(contrastRatio([255, 255, 255], [255, 255, 255])).toBeCloseTo(1, 5);
    // #767676 on white is the classic "just passes AA" grey: 4.54:1.
    expect(contrastOf("#767676", "#ffffff")).toBeCloseTo(4.54, 2);
  });

  it("is symmetric", () => {
    expect(contrastRatio([10, 90, 200], [240, 240, 10])).toBe(
      contrastRatio([240, 240, 10], [10, 90, 200]),
    );
  });

  it("parses hex and rgb() with alpha, and rejects anything else", () => {
    expect(parseColor("#0969da")).toEqual({ rgb: [9, 105, 218], alpha: 1 });
    expect(parseColor("rgb(1 2 3 / 0.5)")).toEqual({ rgb: [1, 2, 3], alpha: 0.5 });
    expect(parseColor("rgb(1 2 3)").alpha).toBe(1);
    expect(() => parseColor("red")).toThrow("Unsupported colour");
  });

  it("composites translucent colours over an opaque background", () => {
    expect(composite("rgb(0 0 0 / 0.5)", "#ffffff")).toEqual([128, 128, 128]);
  });
});

describe("semantic token completeness", () => {
  it("defines every token in every theme, with no extras", () => {
    for (const [name, theme] of Object.entries(themes)) {
      expect(Object.keys(theme).sort(), name).toEqual([...colorTokenNames].sort());
    }
  });
});

describe.each(Object.entries(themes))("UI contrast in the %s theme", (_name, theme) => {
  for (const { fg, bg, kind } of contrastPairs) {
    const min = minimumRatio[kind];
    it(`${fg} on ${bg} (${kind}) is at least ${min}:1`, () => {
      expect(contrastOf(theme[fg], theme[bg])).toBeGreaterThanOrEqual(min);
    });
  }
});

describe.each(Object.entries(boardThemes))("board contrast in the %s board theme", (_n, board) => {
  it("keeps coordinates readable (4.5:1) on their own square colour", () => {
    expect(contrastOf(board["coordinate-on-light"], board["square-light"])).toBeGreaterThanOrEqual(
      4.5,
    );
    expect(contrastOf(board["coordinate-on-dark"], board["square-dark"])).toBeGreaterThanOrEqual(
      4.5,
    );
  });

  it("keeps the light and dark squares distinguishable from each other (3:1)", () => {
    expect(contrastOf(board["square-dark"], board["square-light"])).toBeGreaterThanOrEqual(3);
  });

  // Arrow brushes are deliberately not asserted at 3:1: no single translucent hue can reach
  // 3:1 on both a light and a mid-dark square. #231 must give arrows an outline instead.
});
