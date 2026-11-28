import { type Board, boardsEqual, createBoard, putPiece } from "./board.ts";
import { type CastlingRights, Color, type Coord, PieceType, type Square } from "./types.ts";

/**
 * Full game state needed to continue a game from FEN. Immutable by convention: every field is
 * readonly, and operations that change a position return a new one.
 */
export interface Position {
  readonly board: Board;
  readonly turn: Color;
  readonly castling: CastlingRights;
  /** Square a pawn may capture onto en passant (the square it skipped), or null. */
  readonly epSquare: Square | null;
  /** Plies since the last capture or pawn move (fifty-move rule). */
  readonly halfmoveClock: number;
  /** Starts at 1, incremented after Black moves. */
  readonly fullmoveNumber: number;
}

export const NO_CASTLING: CastlingRights = {
  white: { kingSide: null, queenSide: null },
  black: { kingSide: null, queenSide: null },
};

/** Both sides keep both rights with rooks on the h and a files (standard chess). */
export const STANDARD_CASTLING: CastlingRights = {
  white: { kingSide: 7, queenSide: 0 },
  black: { kingSide: 7, queenSide: 0 },
};

/** Back-rank piece order for a Chess960 or standard start, by file. */
export function backRankPosition(
  order: readonly PieceType[],
  rookFiles: readonly [Coord, Coord],
): Position {
  const board = createBoard();
  order.forEach((type, file) => {
    putPiece(board, file, { color: Color.White, type });
    putPiece(board, 56 + file, { color: Color.Black, type });
    putPiece(board, 8 + file, { color: Color.White, type: PieceType.Pawn });
    putPiece(board, 48 + file, { color: Color.Black, type: PieceType.Pawn });
  });
  const [q, k] = rookFiles;
  return {
    board,
    turn: Color.White,
    castling: { white: { kingSide: k, queenSide: q }, black: { kingSide: k, queenSide: q } },
    epSquare: null,
    halfmoveClock: 0,
    fullmoveNumber: 1,
  };
}

export function startingPosition(): Position {
  const { Rook, Knight, Bishop, Queen, King } = PieceType;
  return backRankPosition([Rook, Knight, Bishop, Queen, King, Bishop, Knight, Rook], [0, 7]);
}

export function castlingEqual(a: CastlingRights, b: CastlingRights): boolean {
  return (
    a.white.kingSide === b.white.kingSide &&
    a.white.queenSide === b.white.queenSide &&
    a.black.kingSide === b.black.kingSide &&
    a.black.queenSide === b.black.queenSide
  );
}

export function positionsEqual(a: Position, b: Position): boolean {
  return (
    a.turn === b.turn &&
    a.epSquare === b.epSquare &&
    a.halfmoveClock === b.halfmoveClock &&
    a.fullmoveNumber === b.fullmoveNumber &&
    castlingEqual(a.castling, b.castling) &&
    boardsEqual(a.board, b.board)
  );
}
