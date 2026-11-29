// Position-level rules on top of move generation: legality of a position, draw-by-material,
// and the overall game status. Repetition draws need the hashes of earlier positions, so they
// are decided from a history passed to `gameStatus` (see game.ts).

import { popcount32 } from "./bitboard.ts";
import { countRepetitions, repetitionKey } from "./game.ts";
import { attackersOfKing, isCheck, legalMoveCount, SearchStack } from "./movegen.ts";
import type { Position } from "./position.ts";
import { Color, PieceType } from "./types.ts";
import { type Hash64, hashPosition } from "./zobrist.ts";

export const POSITION_ISSUES = [
  "kings_adjacent",
  "opponent_in_check",
  "too_many_checkers",
  "too_many_promoted_pieces",
] as const;
export type PositionIssue = (typeof POSITION_ISSUES)[number];

const scratch = new SearchStack(1);

function count(position: Position, color: Color, type: PieceType): number {
  const i = color * 12 + type * 2;
  return popcount32(position.board[i] as number) + popcount32(position.board[i + 1] as number);
}

function kingSquare(position: Position, color: Color): number {
  const i = color * 12 + PieceType.King * 2;
  const lo = position.board[i] as number;
  return lo !== 0 ? 31 - Math.clz32(lo & -lo) : 63 - Math.clz32(position.board[i + 1] as number);
}

/**
 * Everything that makes `position` unreachable in a legal game, beyond the structural checks that
 * `parseFen` already does (one king each, pawns not on the back ranks, en passant consistency):
 *
 * - `kings_adjacent`: the kings touch.
 * - `opponent_in_check`: the side NOT to move is in check (the side to move would capture the king).
 * - `too_many_checkers`: the side to move is attacked by three or more pieces.
 * - `too_many_promoted_pieces`: a side has more pieces than 8 pawns can account for, e.g. 8 pawns
 *   and a second queen (every extra queen, rook, bishop or knight beyond the starting set must
 *   have been a pawn).
 */
export function positionIssues(position: Position): PositionIssue[] {
  const issues: PositionIssue[] = [];
  const wk = kingSquare(position, Color.White);
  const bk = kingSquare(position, Color.Black);
  const dx = Math.abs((wk & 7) - (bk & 7));
  const dy = Math.abs((wk >> 3) - (bk >> 3));
  if (Math.max(dx, dy) <= 1) issues.push("kings_adjacent");
  scratch.load(0, position);
  if (attackersOfKing(scratch, 0, position.turn ^ 1) > 0) issues.push("opponent_in_check");
  // Checkers on the side to move: more than two is impossible (a move gives at most a double check).
  if (attackersOfKing(scratch, 0, position.turn) > 2) issues.push("too_many_checkers");
  for (const color of [Color.White, Color.Black] as const) {
    const extra =
      Math.max(0, count(position, color, PieceType.Queen) - 1) +
      Math.max(0, count(position, color, PieceType.Rook) - 2) +
      Math.max(0, count(position, color, PieceType.Bishop) - 2) +
      Math.max(0, count(position, color, PieceType.Knight) - 2);
    if (count(position, color, PieceType.Pawn) + extra > 8) {
      issues.push("too_many_promoted_pieces");
      break;
    }
  }
  return issues;
}

/** True when `positionIssues(position)` is empty. */
export function isValid(position: Position): boolean {
  return positionIssues(position).length === 0;
}

/**
 * True when neither side can ever deliver mate: bare kings, a single minor piece, or only bishops
 * that all stand on squares of one colour (any number of them, for either side). Any pawn, rook
 * or queen, or a knight together with another minor piece, keeps mate possible.
 */
export function hasInsufficientMaterial(position: Position): boolean {
  let knights = 0;
  let bishops = 0;
  let darkBishops = 0;
  const DARK = 0xaa55aa55; // dark squares (a1 is dark) in both the low and the high word
  for (const color of [Color.White, Color.Black] as const) {
    if (
      count(position, color, PieceType.Pawn) +
        count(position, color, PieceType.Rook) +
        count(position, color, PieceType.Queen) >
      0
    ) {
      return false;
    }
    knights += count(position, color, PieceType.Knight);
    bishops += count(position, color, PieceType.Bishop);
    const i = color * 12 + PieceType.Bishop * 2;
    darkBishops +=
      popcount32((position.board[i] as number) & DARK) +
      popcount32((position.board[i + 1] as number) & DARK);
  }
  if (knights + bishops <= 1) return true;
  return knights === 0 && (darkBishops === 0 || darkBishops === bishops);
}

export const GAME_STATUSES = [
  "ongoing",
  "checkmate",
  "stalemate",
  "insufficient_material",
  "fifty_move",
  "threefold_repetition",
  "seventy_five_move",
  "fivefold_repetition",
] as const;
export type GameStatus = (typeof GAME_STATUSES)[number];

/**
 * Terminal state of `position` by the rules a game can decide. Checkmate and stalemate win over
 * the draw rules, because a mate on move 100 is still a mate.
 *
 * `history` is the repetition keys of the earlier positions of the game (`GameState.history`).
 * Without it repetitions cannot be seen. Order among draws: dead position, then the automatic
 * ones (fivefold repetition, 75 moves: the game is over), then the claimable ones (threefold
 * repetition, 50 moves: a player may claim, so the status reports that a draw is available).
 */
export function gameStatus(position: Position, history: readonly Hash64[] = []): GameStatus {
  if (legalMoveCount(position) === 0) return isCheck(position) ? "checkmate" : "stalemate";
  if (hasInsufficientMaterial(position)) return "insufficient_material";
  const repetitions =
    history.length === 0
      ? 1
      : countRepetitions(position, repetitionKey(position, hashPosition(position)), history);
  if (repetitions >= 5) return "fivefold_repetition";
  if (position.halfmoveClock >= 150) return "seventy_five_move";
  if (repetitions >= 3) return "threefold_repetition";
  if (position.halfmoveClock >= 100) return "fifty_move";
  return "ongoing";
}
