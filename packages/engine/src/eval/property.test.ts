// Property tests: instead of picking examples, state a rule and let fast-check hunt for a
// counterexample across thousands of generated inputs (and shrink it to the smallest one).
import { Color } from "@kingside/chess-core";
import { parseEval } from "@kingside/chess-core/pgn";
import fc from "fast-check";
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
import { cpToWinPercent, gradedWinPercent, winPercent } from "./win-percent.ts";

/** Any real number, including ±Infinity: the clamp must cope. */
const anyCp = fc.double({ noNaN: true });
/** Engine-realistic integers, well past Stockfish's tablebase-win scores (about ±20 000). */
const engineCp = fc.integer({ min: -100_000, max: 100_000 });
/** Canonical evals never hold `mate: 0` (see normaliseScore). */
const mateMoves = fc.integer({ min: -500, max: 500 }).filter((m) => m !== 0);
const anyEval: fc.Arbitrary<Eval> = fc.oneof(
  engineCp.map((cp) => ({ cp })),
  mateMoves.map((mate) => ({ mate })),
);
const anyTurn = fc.constantFrom(Color.White, Color.Black);

const SYMMETRY_TOLERANCE = 1e-9;

describe("win percentage properties", () => {
  it("is symmetric: winPercent(-x) = 100 - winPercent(x)", () => {
    fc.assert(
      fc.property(anyCp, (cp) => {
        expect(Math.abs(cpToWinPercent(-cp) - (100 - cpToWinPercent(cp)))).toBeLessThan(
          SYMMETRY_TOLERANCE,
        );
      }),
    );
  });

  it("is symmetric for whole evals, mates included, in both curves", () => {
    fc.assert(
      fc.property(anyEval, (e) => {
        for (const f of [winPercent, gradedWinPercent]) {
          expect(Math.abs(f(flipEval(e)) - (100 - f(e)))).toBeLessThan(SYMMETRY_TOLERANCE);
        }
      }),
    );
  });

  it("is monotone non-decreasing in centipawns", () => {
    fc.assert(
      fc.property(anyCp, anyCp, (a, b) => {
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        expect(cpToWinPercent(lo)).toBeLessThanOrEqual(cpToWinPercent(hi));
      }),
    );
  });

  it("is always finite and within 0..100, for any mate distance", () => {
    const hugeMate = fc.integer().filter((m) => m !== 0);
    fc.assert(
      fc.property(
        fc.oneof(
          anyEval,
          hugeMate.map((mate) => ({ mate })),
        ),
        (e) => {
          for (const f of [winPercent, gradedWinPercent]) {
            const p = f(e);
            expect(Number.isFinite(p)).toBe(true);
            expect(p).toBeGreaterThanOrEqual(0);
            expect(p).toBeLessThanOrEqual(100);
          }
        },
      ),
    );
  });

  it("agrees with compareEvals: a better eval never has a lower win percentage", () => {
    fc.assert(
      fc.property(anyEval, anyEval, (a, b) => {
        if (compareEvals(a, b) <= 0) return;
        expect(winPercent(a)).toBeGreaterThanOrEqual(winPercent(b));
        expect(gradedWinPercent(a)).toBeGreaterThanOrEqual(gradedWinPercent(b));
      }),
    );
  });
});

describe("point-of-view properties", () => {
  it("flipping twice is the identity", () => {
    fc.assert(
      fc.property(anyEval, (e) => {
        expect(flipEval(flipEval(e))).toEqual(e);
      }),
    );
  });

  it("flipping reverses the order", () => {
    fc.assert(
      fc.property(anyEval, anyEval, (a, b) => {
        expect(Math.sign(compareEvals(flipEval(a), flipEval(b)))).toBe(
          -Math.sign(compareEvals(a, b)) || 0,
        );
      }),
    );
  });

  it("compareEvals is antisymmetric", () => {
    fc.assert(
      fc.property(anyEval, anyEval, (a, b) => {
        expect(Math.sign(compareEvals(a, b))).toBe(-Math.sign(compareEvals(b, a)) || 0);
      }),
    );
  });

  it("viewing a normalised score from the side to move gives back the engine's score", () => {
    const score: fc.Arbitrary<Score> = fc.oneof(
      engineCp.map((value) => ({ kind: "cp" as const, value })),
      mateMoves.map((value) => ({ kind: "mate" as const, value })),
    );
    fc.assert(
      fc.property(score, anyTurn, (s, turn) => {
        const back = evalForSide(normaliseScore(s, turn), turn);
        expect(back).toEqual(s.kind === "cp" ? { cp: s.value } : { mate: s.value });
      }),
    );
  });
});

describe("formatting agrees with chess-core's PGN [%eval] parser", () => {
  it("parseEval(displayEval(e)) gives e back", () => {
    fc.assert(
      fc.property(anyEval, (e) => {
        expect(parseEval(displayEval(e))).toEqual(e);
      }),
    );
  });
});
