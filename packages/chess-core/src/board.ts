import { bit, forEachSquare, isHigh } from "./bitboard.ts";
import type { Color, Piece, PieceType, Square } from "./types.ts";

/**
 * Piece placement as 12 bitboards (6 piece types x 2 colours), each a (lo, hi) uint32 pair,
 * packed in one `Uint32Array(24)`: the pair for (color, type) starts at `(color * 6 + type) * 2`.
 * One flat typed array is cache-friendly, cheap to clone (`slice`) and trivially serialisable.
 *
 * Treat a Board stored inside a Position as immutable; only builders (FEN parser) mutate a
 * board they just created.
 */
export type Board = Uint32Array;

export const BOARD_WORDS = 24;

export function createBoard(): Board {
  return new Uint32Array(BOARD_WORDS);
}

export function cloneBoard(board: Board): Board {
  return board.slice();
}

function index(piece: Piece, square: Square): number {
  return (piece.color * 6 + piece.type) * 2 + (isHigh(square) ? 1 : 0);
}

/** Puts `piece` on `square` (mutates). The square must be empty. */
export function putPiece(board: Board, square: Square, piece: Piece): void {
  const i = index(piece, square);
  board[i] = ((board[i] ?? 0) | bit(square)) >>> 0;
}

/** Piece on `square`, or null. Scans the 12 boards; fine for I/O, movegen should use bitboards. */
export function pieceAt(board: Board, square: Square): Piece | null {
  const mask = bit(square);
  const half = isHigh(square) ? 1 : 0;
  for (let color = 0; color < 2; color++) {
    for (let type = 0; type < 6; type++) {
      if (((board[(color * 6 + type) * 2 + half] ?? 0) & mask) !== 0) {
        return { color: color as Color, type: type as PieceType };
      }
    }
  }
  return null;
}

/** The (lo, hi) bitboard of `color`'s pieces of `type`. */
export function pieceBitboard(
  board: Board,
  color: Color,
  type: PieceType,
): readonly [number, number] {
  const i = (color * 6 + type) * 2;
  return [board[i] ?? 0, board[i + 1] ?? 0];
}

/**
 * Expands the bitboards into a 64-entry mailbox: `code = color * 6 + type`, or -1 when empty.
 * One pass over the 12 boards, so serialisers pay once instead of once per square.
 */
export function toMailbox(board: Board): Int8Array {
  const squares = new Int8Array(64).fill(-1);
  for (let code = 0; code < 12; code++) {
    forEachSquare(board[code * 2] ?? 0, board[code * 2 + 1] ?? 0, (sq) => {
      squares[sq] = code;
    });
  }
  return squares;
}

/** (lo, hi) occupancy of every piece of `color`. */
export function colorOccupancy(board: Board, color: Color): readonly [number, number] {
  let lo = 0;
  let hi = 0;
  for (let type = 0; type < 6; type++) {
    lo |= board[(color * 6 + type) * 2] ?? 0;
    hi |= board[(color * 6 + type) * 2 + 1] ?? 0;
  }
  return [lo >>> 0, hi >>> 0];
}

export function boardsEqual(a: Board, b: Board): boolean {
  for (let i = 0; i < BOARD_WORDS; i++) if (a[i] !== b[i]) return false;
  return true;
}
