import { Color } from "@kingside/chess-core";
import { describe, expect, it } from "vitest";
import type { Score } from "../types.ts";
import {
  compareEvals,
  displayEval,
  type Eval,
  evalForSide,
  flipEval,
  normaliseScore,
} from "./normalise.ts";

const cp = (value: number): Score => ({ kind: "cp", value });
const mate = (value: number): Score => ({ kind: "mate", value });

describe("normaliseScore", () => {
  it("keeps the score when White is to move", () => {
    expect(normaliseScore(cp(35), Color.White)).toEqual({ cp: 35 });
    expect(normaliseScore(mate(3), Color.White)).toEqual({ mate: 3 });
  });

  it("flips the score when Black is to move", () => {
    // Black to move and Black is better by 0.35: White's view is -0.35.
    expect(normaliseScore(cp(35), Color.Black)).toEqual({ cp: -35 });
    // Black to move and Black gets mated in 2: White mates in 2.
    expect(normaliseScore(mate(-2), Color.Black)).toEqual({ mate: 2 });
  });

  it("never produces -0", () => {
    expect(Object.is((normaliseScore(cp(0), Color.Black) as { cp: number }).cp, 0)).toBe(true);
  });

  it("drops the bound", () => {
    expect(normaliseScore({ kind: "cp", value: 10, bound: "lower" }, Color.White)).toEqual({
      cp: 10,
    });
  });

  it("turns 'already checkmated' (mate 0) into a mate in 1 for the winner", () => {
    expect(normaliseScore(mate(0), Color.White)).toEqual({ mate: -1 }); // White is mated
    expect(normaliseScore(mate(0), Color.Black)).toEqual({ mate: 1 }); // Black is mated
  });
});

describe("flipEval and evalForSide", () => {
  it("negate cp and mate", () => {
    expect(flipEval({ cp: 120 })).toEqual({ cp: -120 });
    expect(flipEval({ mate: -4 })).toEqual({ mate: 4 });
  });

  it("evalForSide is the identity for White and a flip for Black", () => {
    expect(evalForSide({ cp: 50 }, Color.White)).toEqual({ cp: 50 });
    expect(evalForSide({ cp: 50 }, Color.Black)).toEqual({ cp: -50 });
  });
});

describe("compareEvals", () => {
  it("sorts worst-for-White first: mated, then cp, then mates (slow to fast)", () => {
    const evals: Eval[] = [
      { cp: 300 },
      { mate: 5 },
      { mate: -1 },
      { cp: -300 },
      { mate: 1 },
      { cp: 0 },
      { mate: -5 },
    ];
    expect([...evals].sort(compareEvals).map(displayEval)).toEqual([
      "#-1",
      "#-5",
      "-3.00",
      "0.00",
      "+3.00",
      "#5",
      "#1",
    ]);
  });

  it("is 0 for equal evaluations", () => {
    expect(compareEvals({ cp: 12 }, { cp: 12 })).toBe(0);
    expect(compareEvals({ mate: 3 }, { mate: 3 })).toBe(0);
  });
});

describe("displayEval", () => {
  it.each<[Eval, string]>([
    [{ cp: 32 }, "+0.32"],
    [{ cp: -150 }, "-1.50"],
    [{ cp: 0 }, "0.00"],
    [{ cp: -0.4 }, "0.00"], // rounds to zero: no "-0.00"
    [{ cp: 1234 }, "+12.34"],
    [{ mate: 3 }, "#3"],
    [{ mate: -4 }, "#-4"],
  ])("%o is %s", (evaluation, text) => {
    expect(displayEval(evaluation)).toBe(text);
  });
});
