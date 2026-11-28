// Core chess vocabulary. Everything here is erasable TypeScript (no enums): a `const` object
// gives runtime names, and a union type of its values gives compile-time safety. The numeric
// values are load-bearing: they index bitboard arrays (see board.ts) and must not be reordered.

/** Side to move / piece owner. Numeric so it can index arrays: `board[color * 6 + type]`. */
export const Color = { White: 0, Black: 1 } as const;
export type Color = (typeof Color)[keyof typeof Color];

/** Piece kinds, in the order used by every table in this package. */
export const PieceType = { Pawn: 0, Knight: 1, Bishop: 2, Rook: 3, Queen: 4, King: 5 } as const;
export type PieceType = (typeof PieceType)[keyof typeof PieceType];

export interface Piece {
  readonly color: Color;
  readonly type: PieceType;
}

/**
 * Square index 0..63 using little-endian rank-file mapping: a1 = 0, b1 = 1, ... h1 = 7, a2 = 8,
 * ... h8 = 63. `square = rank * 8 + file`. Plain number (not branded) so hot loops stay cheap;
 * use `isSquare` at trust boundaries.
 */
export type Square = number;

/** File or rank index 0..7 (a..h, 1..8). */
export type Coord = number;

/**
 * Castling rights stored as the *file of the castling rook* (0..7), or null when the right is
 * gone. Storing the rook's file instead of a K/Q flag is what makes Chess960 work: in a
 * Chess960 start the rooks may be on any files, so "kingside" only means "the rook on the
 * king's right". In standard chess these are 7 (h) and 0 (a).
 */
export interface SideCastling {
  readonly kingSide: Coord | null;
  readonly queenSide: Coord | null;
}

export interface CastlingRights {
  readonly white: SideCastling;
  readonly black: SideCastling;
}
