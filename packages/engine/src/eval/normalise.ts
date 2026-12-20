// One canonical evaluation: always from White's point of view.
//
// UCI engines report scores from the side to move's point of view, so the same position reads
// "+0.50" with White to move and "-0.50" after a null move. If that convention leaked into the
// game tree, every consumer (eval graph, accuracy, PGN export) would need to know whose turn it
// was and flip the sign itself, and one of them would get it wrong. So we convert exactly once,
// at the boundary where engine output enters the app, and everything downstream sees White's view.
// This is the same convention as PGN `[%eval]` comments, so the type is chess-core's `Eval`.
import { Color } from "@kingside/chess-core";
import type { Eval } from "@kingside/chess-core/tree";
import type { Score } from "../types.ts";

/**
 * An engine evaluation from White's point of view: `{ cp }` in centipawns (positive is good for
 * White) or `{ mate }` in moves (positive: White mates in that many, negative: Black does).
 * Re-exported from `@kingside/chess-core/tree`, where game-tree nodes store it.
 */
export type { Eval };

/** `0 - x` instead of `-x`, so flipping 0 gives 0 and not -0 (which `Object.is` and tests notice). */
function negate(x: number): number {
  return 0 - x;
}

/**
 * Converts a UCI score (side to move's view) into a White-view {@link Eval}. Drops `bound`:
 * a bounded score is only a limit, and callers should grade exact scores.
 *
 * UCI `mate 0` means "the side to move is already checkmated". White's view cannot say who that
 * is with a plain 0 (there is no "-0" that survives JSON), so it becomes a mate in 1 for the
 * winner: `#1` if Black is mated, `#-1` if White is. It sorts and grades the same as the real thing.
 * A finished game should be scored from the rules anyway, not by asking the engine.
 */
export function normaliseScore(score: Score, turn: Color): Eval {
  const sideToMove: Eval =
    score.kind === "cp" ? { cp: score.value } : { mate: score.value === 0 ? -1 : score.value };
  return turn === Color.White ? sideToMove : flipEval(sideToMove);
}

/** The same evaluation from the other side's point of view: `+0.50` becomes `-0.50`, `#3` becomes `#-3`. */
export function flipEval(evaluation: Eval): Eval {
  return "mate" in evaluation ? { mate: negate(evaluation.mate) } : { cp: negate(evaluation.cp) };
}

/**
 * A White-view evaluation seen from `color`'s side, e.g. to ask "how good was this for the player
 * who just moved?". `winPercent(evalForSide(e, Color.Black))` is Black's winning chance.
 */
export function evalForSide(evaluation: Eval, color: Color): Eval {
  return color === Color.White ? evaluation : flipEval(evaluation);
}

/**
 * A sort key, compared left to right (like sorting by surname, then first name); bigger is better
 * for White. First the tier: -1 Black mates, 0 a centipawn score, 1 White mates. Then the value
 * within the tier: the centipawns, or `-mate`, so #1 beats #5 and #-5 beats #-1.
 * `{ mate: 0 }` falls in the Black-mates tier: a loss for White, as in Lichess.
 */
function rank(evaluation: Eval): readonly [tier: number, value: number] {
  if ("cp" in evaluation) return [0, evaluation.cp];
  return [evaluation.mate > 0 ? 1 : -1, -evaluation.mate];
}

/**
 * Orders two White-view evaluations by how good they are for White: negative if `a` is worse,
 * 0 if equal, positive if `a` is better. Order, best first:
 * `#1 > #5 > +3.00 > 0.00 > -3.00 > #-5 > #-1`.
 * Every mate beats every centipawn score, and a faster mate beats a slower one. Works directly as
 * an `Array.prototype.sort` comparator (worst first); use `(a, b) => compareEvals(b, a)` for best first.
 */
export function compareEvals(a: Eval, b: Eval): number {
  const [tierA, valueA] = rank(a);
  const [tierB, valueB] = rank(b);
  return tierA - tierB || valueA - valueB;
}

/**
 * Human-readable evaluation in pawns, as shown next to the board: `+0.32`, `-1.50`, `0.00`,
 * `#3`, `#-4`. Positive scores get a `+` so the sign is never ambiguous at a glance.
 * For PGN `[%eval]` text (no `+`) use chess-core's `formatEval` instead.
 */
export function displayEval(evaluation: Eval): string {
  if ("mate" in evaluation) return `#${evaluation.mate}`;
  const pawns = (Math.abs(evaluation.cp) / 100).toFixed(2);
  if (pawns === "0.00") return pawns;
  return `${evaluation.cp > 0 ? "+" : "-"}${pawns}`;
}
