/**
 * Evaluations in one canonical form (White's point of view) and the Lichess win-percentage curve.
 * Pure functions only; also available as `@kingside/engine/eval`.
 */
export {
  compareEvals,
  displayEval,
  type Eval,
  evalForSide,
  flipEval,
  normaliseScore,
} from "./normalise.ts";
export {
  CP_CEILING,
  cpToWinPercent,
  gradedWinPercent,
  mateToCp,
  WIN_PERCENT_SLOPE,
  winPercent,
} from "./win-percent.ts";
