import { type Board, createBoard, pieceAt, putPiece, toMailbox } from "./board.ts";
import { legalEpSquare } from "./movegen.ts";
import type { Position } from "./position.ts";
import { err, ok, type Result } from "./result.ts";
import { FILE_NAMES, fileOf, rankOf, squareFromName, squareName, squareOf } from "./square.ts";
import { type CastlingRights, Color, type Coord, PieceType, type SideCastling } from "./types.ts";

export const FEN_ERROR_CODES = [
  "wrong_field_count",
  "invalid_piece_char",
  "invalid_rank_count",
  "invalid_rank_length",
  "too_many_pieces",
  "too_many_pawns",
  "missing_king",
  "too_many_kings",
  "pawn_on_back_rank",
  "invalid_side_to_move",
  "invalid_castling",
  "invalid_en_passant",
  "invalid_halfmove_clock",
  "invalid_fullmove_number",
] as const;
export type FenErrorCode = (typeof FEN_ERROR_CODES)[number];

/** Structured parse failure. `field` is the 0-based FEN field (0 placement ... 5 fullmove); for
 * a wrong field count it is the index of the first missing or unexpected field. */
export interface FenError {
  readonly code: FenErrorCode;
  readonly field: number;
  /** Rank index (0 = first rank written in the FEN, i.e. rank 8) or character offset when relevant. */
  readonly at: number | null;
  readonly message: string;
}

const fail = (code: FenErrorCode, field: number, message: string, at: number | null = null) =>
  err<FenError>({ code, field, at, message });

const PIECE_LETTERS = "pnbrqk";
export const STANDARD_START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

function parsePlacement(text: string): Result<Board, FenError> {
  const ranks = text.split("/");
  if (ranks.length !== 8) {
    return fail("invalid_rank_count", 0, `expected 8 ranks, found ${ranks.length}`);
  }
  const board = createBoard();
  type Count = { total: number; pawns: number; kings: number };
  const counts: [Count, Count] = [
    { total: 0, pawns: 0, kings: 0 },
    { total: 0, pawns: 0, kings: 0 },
  ];
  for (let i = 0; i < 8; i++) {
    const rank = 7 - i;
    let file = 0;
    for (const ch of ranks[i] as string) {
      const lower = ch.toLowerCase();
      const type = PIECE_LETTERS.indexOf(lower);
      if (ch >= "1" && ch <= "8") {
        file += Number(ch);
      } else if (type < 0) {
        return fail("invalid_piece_char", 0, `unexpected character '${ch}'`, i);
      } else {
        if (file > 7)
          return fail("invalid_rank_length", 0, `rank ${rank + 1} has more than 8 files`, i);
        const color = ch === lower ? Color.Black : Color.White;
        if (type === PieceType.Pawn && (rank === 0 || rank === 7)) {
          return fail("pawn_on_back_rank", 0, `pawn on rank ${rank + 1}`, i);
        }
        const c = counts[color];
        c.total++;
        if (type === PieceType.Pawn) c.pawns++;
        if (type === PieceType.King) c.kings++;
        putPiece(board, squareOf(file, rank), { color, type: type as PieceType });
        file++;
      }
      if (file > 8)
        return fail("invalid_rank_length", 0, `rank ${rank + 1} has more than 8 files`, i);
    }
    if (file !== 8)
      return fail("invalid_rank_length", 0, `rank ${rank + 1} has ${file} files, expected 8`, i);
  }
  for (const color of [Color.White, Color.Black]) {
    const name = color === Color.White ? "white" : "black";
    const c = counts[color];
    if (c.kings === 0) return fail("missing_king", 0, `${name} has no king`);
    if (c.kings > 1) return fail("too_many_kings", 0, `${name} has ${c.kings} kings`);
    if (c.pawns > 8) return fail("too_many_pawns", 0, `${name} has ${c.pawns} pawns`);
    if (c.total > 16) return fail("too_many_pieces", 0, `${name} has ${c.total} pieces`);
  }
  return ok(board);
}

function isPiece(board: Board, file: Coord, rank: Coord, color: Color, type: PieceType): boolean {
  const p = pieceAt(board, squareOf(file, rank));
  return p !== null && p.color === color && p.type === type;
}

function kingFile(board: Board, color: Color): Coord | null {
  const rank = color === Color.White ? 0 : 7;
  for (let f = 0; f < 8; f++) if (isPiece(board, f, rank, color, PieceType.King)) return f;
  return null;
}

/** The rook X-FEN means by K/Q: outermost rook on the back rank on that side of the king. */
function outermostRook(board: Board, color: Color, king: Coord, side: "k" | "q"): Coord | null {
  const rank = color === Color.White ? 0 : 7;
  const files = side === "k" ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
  for (const f of files) {
    if (side === "k" ? f <= king : f >= king) return null;
    if (isPiece(board, f, rank, color, PieceType.Rook)) return f;
  }
  return null;
}

function parseCastling(text: string, board: Board): Result<CastlingRights, FenError> {
  const rights = {
    white: { kingSide: null, queenSide: null },
    black: { kingSide: null, queenSide: null },
  } as {
    white: { kingSide: Coord | null; queenSide: Coord | null };
    black: { kingSide: Coord | null; queenSide: Coord | null };
  };
  if (text === "-") return ok(rights);
  if (text.length === 0 || text.length > 4)
    return fail("invalid_castling", 2, `bad castling field '${text}'`);
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] as string;
    const color = ch === ch.toUpperCase() ? Color.White : Color.Black;
    const lower = ch.toLowerCase();
    const side = color === Color.White ? rights.white : rights.black;
    const king = kingFile(board, color);
    const fileIndex = FILE_NAMES.indexOf(lower);
    if (!/^[a-hA-H]$|^[kqKQ]$/.test(ch))
      return fail("invalid_castling", 2, `unexpected character '${ch}'`, i);
    if (king === null)
      return fail("invalid_castling", 2, `'${ch}' but the king is not on its back rank`, i);
    let rook: Coord | null;
    let kingSide: boolean;
    if (fileIndex >= 0) {
      rook = isPiece(board, fileIndex, color === Color.White ? 0 : 7, color, PieceType.Rook)
        ? fileIndex
        : null;
      kingSide = fileIndex > king;
    } else {
      kingSide = lower === "k";
      rook = outermostRook(board, color, king, kingSide ? "k" : "q");
    }
    if (rook === null || rook === king)
      return fail("invalid_castling", 2, `'${ch}' has no matching rook`, i);
    const key = kingSide ? "kingSide" : "queenSide";
    if (side[key] !== null)
      return fail("invalid_castling", 2, `duplicate castling right '${ch}'`, i);
    side[key] = rook;
  }
  return ok(rights);
}

function parseEnPassant(text: string, turn: Color, board: Board): Result<number | null, FenError> {
  if (text === "-") return ok(null);
  const sq = squareFromName(text);
  if (sq === null) return fail("invalid_en_passant", 3, `'${text}' is not a square`);
  const rank = rankOf(sq);
  // After White's double push Black is to move and the skipped square is on rank 3 (index 2).
  if (rank !== (turn === Color.White ? 5 : 2)) {
    return fail(
      "invalid_en_passant",
      3,
      `${text} is on the wrong rank for ${turn === Color.White ? "white" : "black"} to move`,
    );
  }
  const file = fileOf(sq);
  const pushed = turn === Color.White ? 4 : 3; // rank index of the pawn that just moved two
  const origin = turn === Color.White ? 6 : 1;
  if (pieceAt(board, sq) !== null || pieceAt(board, squareOf(file, origin)) !== null) {
    return fail("invalid_en_passant", 3, `${text} or the pawn's start square is occupied`);
  }
  if (
    !isPiece(board, file, pushed, turn === Color.White ? Color.Black : Color.White, PieceType.Pawn)
  ) {
    return fail(
      "invalid_en_passant",
      3,
      `no pawn in front of ${text} to have just moved two squares`,
    );
  }
  return ok(sq);
}

function parseCounter(text: string, min: number): number | null {
  if (!/^\d{1,9}$/.test(text)) return null;
  const n = Number(text);
  return n >= min ? n : null;
}

/** Parses FEN, X-FEN and Shredder-FEN. Never throws; failures are `{ ok: false, error }`. */
export function parseFen(fen: string): Result<Position, FenError> {
  const trimmed = fen.trim();
  const fields = trimmed === "" ? [] : trimmed.split(/\s+/);
  if (fields.length !== 6) {
    // `field` points at the first missing field, or at the first unexpected extra one.
    return fail(
      "wrong_field_count",
      Math.min(fields.length, 6),
      `expected 6 fields, found ${fields.length}`,
    );
  }
  const [placement, side, castlingText, epText, halfText, fullText] = fields as [
    string,
    string,
    string,
    string,
    string,
    string,
  ];
  const board = parsePlacement(placement);
  if (!board.ok) return board;
  if (side !== "w" && side !== "b")
    return fail("invalid_side_to_move", 1, `expected 'w' or 'b', found '${side}'`);
  const turn = side === "w" ? Color.White : Color.Black;
  const castling = parseCastling(castlingText, board.value);
  if (!castling.ok) return castling;
  const ep = parseEnPassant(epText, turn, board.value);
  if (!ep.ok) return ep;
  const halfmoveClock = parseCounter(halfText, 0);
  if (halfmoveClock === null)
    return fail("invalid_halfmove_clock", 4, `'${halfText}' is not a non-negative integer`);
  const fullmoveNumber = parseCounter(fullText, 1);
  if (fullmoveNumber === null)
    return fail("invalid_fullmove_number", 5, `'${fullText}' is not a positive integer`);
  return ok({
    board: board.value,
    turn,
    castling: castling.value,
    epSquare: ep.value,
    halfmoveClock,
    fullmoveNumber,
  });
}

export type CastlingNotation = "xfen" | "shredder";

function placementToFen(board: Board): string {
  const squares = toMailbox(board);
  const rows: string[] = [];
  for (let rank = 7; rank >= 0; rank--) {
    let row = "";
    let empty = 0;
    for (let file = 0; file < 8; file++) {
      const code = squares[squareOf(file, rank)] as number;
      if (code < 0) {
        empty++;
        continue;
      }
      if (empty > 0) row += empty;
      empty = 0;
      const letter = PIECE_LETTERS[code % 6] as string;
      row += code < 6 ? letter.toUpperCase() : letter;
    }
    rows.push(empty > 0 ? row + empty : row);
  }
  return rows.join("/");
}

function castlingToFen(position: Position, notation: CastlingNotation): string {
  let out = "";
  for (const color of [Color.White, Color.Black]) {
    const side: SideCastling =
      color === Color.White ? position.castling.white : position.castling.black;
    const king = kingFile(position.board, color);
    const emit = (rook: Coord | null, kingSide: boolean) => {
      if (rook === null) return;
      const standard =
        notation === "xfen" &&
        king !== null &&
        outermostRook(position.board, color, king, kingSide ? "k" : "q") === rook;
      const letter = standard ? (kingSide ? "k" : "q") : (FILE_NAMES[rook] as string);
      out += color === Color.White ? letter.toUpperCase() : letter;
    };
    emit(side.kingSide, true);
    emit(side.queenSide, false);
  }
  return out === "" ? "-" : out;
}

export interface ToFenOptions {
  /**
   * Write the en passant square only when the side to move has a legal en passant capture. After
   * every double push the raw square is "available" in theory, but positions that differ only
   * by an uncapturable ep square are the same position for repetition and hashing; normalising
   * makes their FEN (and any hash of it) equal. Default false (write the square as stored).
   */
  readonly legalEpOnly?: boolean;
}

/** Serialises to FEN. X-FEN (default) writes KQkq when unambiguous; Shredder always writes files. */
export function toFen(
  position: Position,
  notation: CastlingNotation = "xfen",
  options: ToFenOptions = {},
): string {
  const epSquare = options.legalEpOnly ? legalEpSquare(position) : position.epSquare;
  const ep = epSquare === null ? "-" : squareName(epSquare);
  return [
    placementToFen(position.board),
    position.turn === Color.White ? "w" : "b",
    castlingToFen(position, notation),
    ep,
    position.halfmoveClock,
    position.fullmoveNumber,
  ].join(" ");
}
