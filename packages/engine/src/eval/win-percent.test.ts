import { describe, expect, it } from "vitest";
import { cpToWinPercent, gradedWinPercent, mateToCp, winPercent } from "./win-percent.ts";

// Expected values computed independently from the published formula,
// 50 + 50 * (2 / (1 + exp(-0.00368208 * clamp(cp, ±1000))) - 1), to 4 decimal places.
const CP_TABLE: ReadonlyArray<readonly [cp: number, percent: number]> = [
  [0, 50],
  [10, 50.9204],
  [25, 52.2997],
  [50, 54.5896],
  [100, 59.1026],
  [150, 63.4672],
  [200, 67.6212],
  [300, 75.1126],
  [400, 81.3487],
  [500, 86.3072],
  [700, 92.9397],
  [1000, 97.5447],
  [5000, 97.5447], // clamped to the 1000 cp ceiling
  [-100, 40.8974],
  [-200, 32.3788],
  [-1000, 2.4553],
];

describe("cpToWinPercent", () => {
  it.each(CP_TABLE)("%i cp is %f%%", (cp, percent) => {
    expect(cpToWinPercent(cp)).toBeCloseTo(percent, 4);
  });

  it("matches the +2.00 threshold Lichess hard-codes as winning chances 0.3524", () => {
    // lila ui/lib/src/ceval/winningChances.ts: "if secondbest eval equivalent of cp is >= 200"
    // compares povChances (-1..+1) with 0.3524. Win% = 50 + 50 * chances.
    expect(cpToWinPercent(200)).toBeCloseTo(50 + 50 * 0.3524, 2);
  });

  it("stays finite for absurd inputs", () => {
    expect(cpToWinPercent(Number.MAX_SAFE_INTEGER)).toBeCloseTo(97.5447, 4);
    expect(cpToWinPercent(Number.NEGATIVE_INFINITY)).toBeCloseTo(2.4553, 4);
  });
});

describe("winPercent (grading: flat mates, as Lichess accuracy)", () => {
  it("uses the curve for centipawns", () => {
    expect(winPercent({ cp: 0 })).toBe(50);
    expect(winPercent({ cp: 200 })).toBeCloseTo(67.6212, 4);
  });

  it("treats every mate as the 1000 cp ceiling", () => {
    expect(winPercent({ mate: 1 })).toBeCloseTo(97.5447, 4);
    expect(winPercent({ mate: 30 })).toBeCloseTo(97.5447, 4);
    expect(winPercent({ mate: -1 })).toBeCloseTo(2.4553, 4);
    expect(winPercent({ mate: 0 })).toBeCloseTo(2.4553, 4); // Lichess: Mate(0) is a loss
  });
});

describe("gradedWinPercent (display: shorter mates closer to the edge)", () => {
  it.each([
    [1, 2000, 99.9367],
    [2, 1900, 99.9085],
    [5, 1600, 99.7244],
    [10, 1100, 98.2881],
    [25, 1100, 98.2881],
  ])("mate in %i is %i cp and %f%%", (mate, cp, percent) => {
    expect(mateToCp(mate)).toBe(cp);
    expect(mateToCp(-mate)).toBe(-cp);
    expect(gradedWinPercent({ mate })).toBeCloseTo(percent, 4);
    expect(gradedWinPercent({ mate: -mate })).toBeCloseTo(100 - percent, 4);
  });

  it("puts every mate above the best centipawn score", () => {
    expect(gradedWinPercent({ mate: 50 })).toBeGreaterThan(gradedWinPercent({ cp: 99_999 }));
  });
});
