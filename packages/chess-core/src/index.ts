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
  type FenParseMode,
  type FenRepair,
  type ParseFenOptions,
  parseFen,
  type RepairedFen,
  repairFen,
  STANDARD_START_FEN,
  type ToFenOptions,
  toFen,
} from "./fen.ts";
export {
  countRepetitions,
  type GameState,
  gameFromPosition,
  playMove,
  repetitionCount,
  repetitionKey,
  startGame,
} from "./game.ts";
export {
  castleSquares,
  type Move,
  MoveFlag,
  movesEqual,
  moveToUci,
  type PromotionPiece,
} from "./move.ts";
export {
  isCheck,
  isCheckmate,
  isLegalMove,
  isStalemate,
  legalEpSquare,
  legalMoveCount,
  legalMoves,
  makeMove,
  makeMoveHashed,
} from "./movegen.ts";
export {
  type FormatOptions,
  moveToLan,
  moveToSan,
  type NotationStyle,
  parseSan,
  parseUci,
  type SanError,
  type SanErrorCode,
  type UciError,
  type UciErrorCode,
  type UciOptions,
} from "./notation.ts";
export { type DivideEntry, perft, perftDivide } from "./perft.ts";
export * as pgn from "./pgn/index.ts";
export {
  NO_CASTLING,
  type Position,
  positionsEqual,
  STANDARD_CASTLING,
  startingPosition,
} from "./position.ts";
export { err, ok, type Result } from "./result.ts";
export {
  GAME_STATUSES,
  type GameStatus,
  gameStatus,
  hasInsufficientMaterial,
  isValid,
  POSITION_ISSUES,
  type PositionIssue,
  positionIssues,
} from "./rules.ts";
export { fileOf, isSquare, rankOf, squareFromName, squareName, squareOf } from "./square.ts";
// Immutable game tree (mainline, variations, annotations, op log). Also at "@kingside/chess-core/tree".
export * as tree from "./tree/index.ts";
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
  epHashFileAt,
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
