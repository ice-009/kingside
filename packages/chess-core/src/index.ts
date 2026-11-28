/** Chess rules, FEN/PGN, Zobrist hashing and compact move encoding. */
export const packageName = "@kingside/chess-core";

export { forEachSquare, lsb32, popcount32 } from "./bitboard.ts";
export {
  type Board,
  boardsEqual,
  cloneBoard,
  colorOccupancy,
  createBoard,
  pieceAt,
  pieceBitboard,
  putPiece,
} from "./board.ts";
export { chess960Position } from "./chess960.ts";
export {
  type CastlingNotation,
  FEN_ERROR_CODES,
  type FenError,
  type FenErrorCode,
  parseFen,
  STANDARD_START_FEN,
  toFen,
} from "./fen.ts";
export {
  NO_CASTLING,
  type Position,
  positionsEqual,
  STANDARD_CASTLING,
  startingPosition,
} from "./position.ts";
export { err, ok, type Result } from "./result.ts";
export { fileOf, isSquare, rankOf, squareFromName, squareName, squareOf } from "./square.ts";
export {
  type CastlingRights,
  Color,
  type Coord,
  type Piece,
  PieceType,
  type SideCastling,
  type Square,
} from "./types.ts";
export {
  castlingKeyIndex,
  epHashFile,
  epKeyIndex,
  type Hash64,
  hashCastling,
  hashEpFile,
  hashEquals,
  hashFromBigInt,
  hashFromHex,
  hashPiece,
  hashPosition,
  hashSide,
  pieceKeyIndex,
  TURN_KEY_INDEX,
  toBigInt,
  toHex,
  xorHash,
  ZERO_HASH,
  ZOBRIST_KEYS,
} from "./zobrist.ts";
