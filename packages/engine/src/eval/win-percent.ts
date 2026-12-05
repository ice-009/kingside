// Centipawns to win percentage, the way Lichess does it.
//
// A centipawn score is unbounded and its meaning is not linear: +1 pawn matters a lot at 0.00
// and almost nothing at +9.00. A logistic curve squashes it into 0..100, where equal steps mean
// roughly equal changes in the chance of winning. Every grading step (accuracy, move labels, the
// eval graph) works on this number, never on raw centipawns.
//
// Sources, both read on 2026-12-05:
// - Server (used for accuracy): lichess-org/scalachess `core/src/main/scala/eval.scala`,
//   `object WinPercent` (commit 0c0c37f). Clamps cp to ±1000 and treats any mate as ±1000.
// - Client (eval bar and graph): lichess-org/lila `ui/lib/src/ceval/winningChances.ts`
//   (commit 36d60b9). Same curve, but grades mates by distance.
// The constant was fitted on Lichess game outcomes: https://github.com/lichess-org/lila/pull/11148
import type { Eval } from "@kingside/chess-core/tree";

/** Slope of the logistic curve, `MULTIPLIER = -0.00368208` in Lichess (the sign is applied below). */
export const WIN_PERCENT_SLOPE = 0.00368208;

/** Centipawns are clamped to ±this before the curve. Lichess's `Eval.Cp.CEILING`. */
export const CP_CEILING = 1000;

/** Lichess's `winningChances`: -1 (Black wins) .. +1 (White wins). No clamping here. */
function winningChances(cp: number): number {
  return 2 / (1 + Math.exp(-WIN_PERCENT_SLOPE * cp)) - 1;
}

function clampCp(cp: number): number {
  return Math.min(Math.max(cp, -CP_CEILING), CP_CEILING);
}

/**
 * White's chance of winning, 0..100, for a centipawn score from White's point of view.
 * `50 + 50 * (2 / (1 + exp(-0.00368208 * cp)) - 1)` with `cp` clamped to ±{@link CP_CEILING}.
 *
 * @example cpToWinPercent(0) === 50; cpToWinPercent(200) ≈ 67.62; cpToWinPercent(5000) ≈ 97.54
 */
export function cpToWinPercent(cp: number): number {
  return 50 + 50 * winningChances(clampCp(cp));
}

/**
 * White's chance of winning, 0..100, as Lichess computes it for accuracy. Use this for grading.
 *
 * A mate counts as ±{@link CP_CEILING} centipawns, so every mate for White is about 97.54 and
 * every mate for Black about 2.46, the same as a +10 or -10 position. That is deliberate: once a
 * position is completely winning, "mate in 3" versus "+15" is not a mistake worth grading, and
 * matching Lichess keeps our accuracy numbers comparable with theirs. `{ mate: 0 }` counts as a
 * loss for White, as in Lichess (see `normaliseScore` for why we never produce it).
 */
export function winPercent(evaluation: Eval): number {
  if ("mate" in evaluation) return cpToWinPercent(evaluation.mate > 0 ? CP_CEILING : -CP_CEILING);
  return cpToWinPercent(evaluation.cp);
}

/**
 * The centipawn value Lichess's eval bar gives a mate: mate in 1 is 2000, mate in 10 or more is
 * 1100, negated for Black. Always beyond the {@link CP_CEILING}, so any mate outranks any score.
 */
export function mateToCp(mate: number): number {
  const cp = (21 - Math.min(10, Math.abs(mate))) * 100;
  return mate > 0 ? cp : -cp;
}

/**
 * Like {@link winPercent}, but a shorter mate is closer to 100 (or 0): mate in 1 ≈ 99.94, mate
 * in 10 or more ≈ 98.29. This is Lichess's eval-bar curve. Use it for display (eval bar, eval
 * graph), where "mate is getting closer" should be visible. Do not use it for grading, or
 * finding a mate in 6 instead of a mate in 5 would show up as a small loss.
 */
export function gradedWinPercent(evaluation: Eval): number {
  if ("mate" in evaluation) return 50 + 50 * winningChances(mateToCp(evaluation.mate));
  return cpToWinPercent(evaluation.cp);
}
