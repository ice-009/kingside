import { fileOf, squareName } from "./square.ts";
import type { PieceType, Square } from "./types.ts";

/** What kind of special move this is. Numeric values are part of the packed encoding. */
export const MoveFlag = { Normal: 0, DoublePush: 1, EnPassant: 2, Castle: 3 } as const;
export type MoveFlag = (typeof MoveFlag)[keyof typeof MoveFlag];

/** Pieces a pawn may promote to. */
export type PromotionPiece =
  | typeof PieceType.Knight
  | typeof PieceType.Bishop
  | typeof PieceType.Rook
  | typeof PieceType.Queen;

/**
 * A move as plain data. Castling is "king takes own rook": `from` is the king's square and `to`
 * is the castling rook's square. That is the only encoding that is unambiguous in Chess960 (the
 * king's destination can equal its start square, or the rook's) and it matches the Lichess and
 * Stockfish `UCI_Chess960` convention. Use `castleSquares` or `moveToUci` for the destinations.
 */
export interface Move {
  readonly from: Square;
  readonly to: Square;
  readonly promotion: PromotionPiece | null;
  readonly flag: MoveFlag;
}

// Packed form used inside the generator so the hot loop never allocates:
//   bits 0-5 from | 6-11 to | 12-14 promotion type (0 = none) | 15-16 flag | 17-19 moved piece
export const packMove = (
  from: number,
  to: number,
  promotion: number,
  flag: number,
  piece: number,
): number => from | (to << 6) | (promotion << 12) | (flag << 15) | (piece << 17);

export const packedFrom = (m: number): number => m & 63;
export const packedTo = (m: number): number => (m >> 6) & 63;
export const packedPromotion = (m: number): number => (m >> 12) & 7;
export const packedFlag = (m: number): number => (m >> 15) & 3;
export const packedPiece = (m: number): number => (m >> 17) & 7;

export function unpackMove(m: number): Move {
  const promotion = packedPromotion(m);
  return {
    from: packedFrom(m),
    to: packedTo(m),
    promotion: promotion === 0 ? null : (promotion as PromotionPiece),
    flag: packedFlag(m) as MoveFlag,
  };
}

export function movesEqual(a: Move, b: Move): boolean {
  return a.from === b.from && a.to === b.to && a.promotion === b.promotion && a.flag === b.flag;
}

/** Where the king and rook end up when castling with the rook on `rookSquare`. */
export function castleSquares(
  kingSquare: Square,
  rookSquare: Square,
): { king: Square; rook: Square } {
  const base = kingSquare & ~7;
  const kingSide = fileOf(rookSquare) > fileOf(kingSquare);
  return { king: base + (kingSide ? 6 : 2), rook: base + (kingSide ? 5 : 3) };
}

const PROMOTION_LETTERS = ["", "n", "b", "r", "q"];

/**
 * UCI text. Castling is written as the king's destination (`e1g1`) unless `chess960` is true,
 * in which case it is king-takes-rook (`e1h1`), as `UCI_Chess960` engines expect.
 */
export function moveToUci(move: Move, chess960 = false): string {
  const to =
    move.flag === MoveFlag.Castle && !chess960 ? castleSquares(move.from, move.to).king : move.to;
  return `${squareName(move.from)}${squareName(to)}${PROMOTION_LETTERS[move.promotion ?? 0]}`;
}
