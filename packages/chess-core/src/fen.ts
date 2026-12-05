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

/**
 * A problem that lenient mode fixed instead of rejecting. `code` and `field` are exactly what
 * strict mode would have returned as the error; `message` says what was wrong and what was done.
 */
export interface FenRepair {
  readonly code: FenErrorCode;
  readonly field: number;
  readonly message: string;
}

/** Where repairs go while parsing: an array in lenient mode, `null` in strict mode. */
type Repairs = FenRepair[] | null;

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

/** The right one castling letter grants, or why it grants nothing. */
function castlingRight(
  ch: string,
  board: Board,
): { color: Color; key: "kingSide" | "queenSide"; rook: Coord } | string {
  if (!/^[a-hA-H]$|^[kqKQ]$/.test(ch)) return `unexpected character '${ch}'`;
  const color = ch === ch.toUpperCase() ? Color.White : Color.Black;
  const lower = ch.toLowerCase();
  const king = kingFile(board, color);
  if (king === null) return `'${ch}' but the king is not on its back rank`;
  const fileIndex = FILE_NAMES.indexOf(lower);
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
  if (rook === null || rook === king) return `'${ch}' has no matching rook`;
  return { color, key: kingSide ? "kingSide" : "queenSide", rook };
}

/**
 * Strict: any bad letter rejects the field. Lenient: a bad letter (stale right whose rook has
 * moved, duplicate, junk character) is dropped and recorded, and the other letters still count.
 * Lenient never *adds* a right, so it cannot make castling legal that the writer did not claim.
 */
function parseCastling(
  text: string,
  board: Board,
  repairs: Repairs,
): Result<CastlingRights, FenError> {
  const rights = {
    white: { kingSide: null, queenSide: null },
    black: { kingSide: null, queenSide: null },
  } as {
    white: { kingSide: Coord | null; queenSide: Coord | null };
    black: { kingSide: Coord | null; queenSide: Coord | null };
  };
  if (text === "-") return ok(rights);
  if (repairs === null && text.length > 4)
    return fail("invalid_castling", 2, `bad castling field '${text}'`);
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] as string;
    const right = castlingRight(ch, board);
    let problem: string | null = null;
    if (typeof right === "string") {
      problem = right;
    } else {
      const side = right.color === Color.White ? rights.white : rights.black;
      if (side[right.key] !== null) problem = `duplicate castling right '${ch}'`;
      else side[right.key] = right.rook;
    }
    if (problem === null) continue;
    if (repairs === null) return fail("invalid_castling", 2, problem, i);
    repairs.push({ code: "invalid_castling", field: 2, message: `${problem}; right dropped` });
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

/** Values lenient mode uses for missing trailing fields: side, castling, ep, halfmove, fullmove. */
const DEFAULT_FIELDS = ["w", "-", "-", "0", "1"] as const;

/**
 * - `"strict"` (default): the input must be a complete, consistent FEN. Use it for data Kingside
 *   wrote itself, and anywhere a silent fix would hide a bug.
 * - `"lenient"`: also accept what real-world tools and people write, as long as the fix cannot
 *   invent information. See `repairFen` for exactly what is repaired.
 */
export type FenParseMode = "strict" | "lenient";

export interface ParseFenOptions {
  readonly mode?: FenParseMode;
}

/**
 * The single parser behind both modes. With `repairs === null` every problem is an error; with an
 * array, the problems that have a safe fix are fixed and recorded there instead. Placement errors
 * are never repaired: a wrong board is a different position, not a sloppy spelling of this one.
 */
function parse(fen: string, repairs: Repairs): Result<Position, FenError> {
  const trimmed = fen.trim();
  const separator = repairs === null ? /\s+/ : /[\s_]+/;
  const fields = trimmed === "" ? [] : trimmed.split(separator);
  if (repairs !== null && fields.length >= 1 && fields.length < 6) {
    const filled = DEFAULT_FIELDS.slice(fields.length - 1);
    repairs.push({
      code: "wrong_field_count",
      field: fields.length,
      message: `found ${fields.length} of 6 fields; filled in '${filled.join(" ")}'`,
    });
    fields.push(...filled);
  } else if (repairs !== null && fields.length === 6 && /_/.test(trimmed)) {
    // Lichess analysis URLs write FEN with underscores; strict mode sees one long field.
    repairs.push({
      code: "wrong_field_count",
      field: 1,
      message: "fields separated by '_'; read as spaces",
    });
  }
  if (fields.length !== 6) {
    // `field` points at the first missing field, or at the first unexpected extra one. Lenient
    // mode still rejects extra fields: with seven or more we cannot tell which six are the FEN.
    return fail(
      "wrong_field_count",
      Math.min(fields.length, 6),
      `expected 6 fields, found ${fields.length}`,
    );
  }
  const [placement, sideText, castlingText, epText, halfText, fullText] = fields as [
    string,
    string,
    string,
    string,
    string,
    string,
  ];
  const board = parsePlacement(placement);
  if (!board.ok) return board;

  let side = sideText;
  if (repairs !== null && (side === "W" || side === "B")) {
    side = side.toLowerCase();
    repairs.push({
      code: "invalid_side_to_move",
      field: 1,
      message: `side to move '${sideText}' read as '${side}'`,
    });
  }
  if (side !== "w" && side !== "b")
    return fail("invalid_side_to_move", 1, `expected 'w' or 'b', found '${sideText}'`);
  const turn = side === "w" ? Color.White : Color.Black;

  const castling = parseCastling(castlingText, board.value, repairs);
  if (!castling.ok) return castling;

  let epSquare: number | null;
  const ep = parseEnPassant(epText, turn, board.value);
  if (ep.ok) {
    epSquare = ep.value;
  } else if (repairs !== null) {
    epSquare = null;
    repairs.push({ ...ep.error, message: `${ep.error.message}; en passant square dropped` });
  } else {
    return ep;
  }

  // Lenient mode only repairs a counter that is a number with a bad value (`-1`, `0`). Text that
  // is not a number at all (`bm` in `... - - bm Ke2;`, an EPD operation) means these fields are
  // probably not counters, so that stays an error rather than being silently replaced.
  const repairable = (text: string) => repairs !== null && /^-?\d{1,9}$/.test(text);
  let halfmoveClock = parseCounter(halfText, 0);
  if (halfmoveClock === null) {
    const message = `'${halfText}' is not a non-negative integer`;
    if (!repairable(halfText)) return fail("invalid_halfmove_clock", 4, message);
    repairs?.push({ code: "invalid_halfmove_clock", field: 4, message: `${message}; set to 0` });
    halfmoveClock = 0;
  }
  let fullmoveNumber = parseCounter(fullText, 1);
  if (fullmoveNumber === null) {
    const message = `'${fullText}' is not a positive integer`;
    if (!repairable(fullText)) return fail("invalid_fullmove_number", 5, message);
    repairs?.push({ code: "invalid_fullmove_number", field: 5, message: `${message}; set to 1` });
    fullmoveNumber = 1;
  }
  return ok({
    board: board.value,
    turn,
    castling: castling.value,
    epSquare,
    halfmoveClock,
    fullmoveNumber,
  });
}

/**
 * Parses FEN, X-FEN and Shredder-FEN. Never throws; failures are `{ ok: false, error }`.
 * Strict by default; pass `{ mode: "lenient" }` to accept sloppy input (see `repairFen`, which
 * also tells you what was fixed).
 */
export function parseFen(fen: string, options: ParseFenOptions = {}): Result<Position, FenError> {
  if (options.mode !== "lenient") return parse(fen, null);
  const repaired = repairFen(fen);
  return repaired.ok ? ok(repaired.value.position) : repaired;
}

export interface RepairedFen {
  readonly position: Position;
  /** What strict mode would have rejected, in field order. Empty when the FEN was already valid. */
  readonly repairs: readonly FenRepair[];
}

/**
 * Lenient parse that reports its fixes. Repaired (each fix is recorded):
 *
 * - missing trailing fields (placement only, or EPD's four fields): filled with `w - - 0 1`
 * - `_` between fields, as in Lichess analysis URLs
 * - side to move `W` / `B`
 * - castling letters with no matching rook or king, duplicates, junk: that letter is dropped
 * - an impossible en passant square: dropped
 * - a negative halfmove clock: 0; a fullmove number below 1 (often `0`): 1
 *
 * Still rejected: anything wrong in the piece placement, seven or more fields, an unknown side
 * to move, a counter that is not a number (e.g. an EPD operation such as `bm Ke2;`). Repairing those would mean guessing the position, not reading it.
 *
 * Guarantees: `toFen(position)` always passes strict `parseFen`, and repairing it again finds
 * nothing to fix (repair is idempotent).
 */
export function repairFen(fen: string): Result<RepairedFen, FenError> {
  const repairs: FenRepair[] = [];
  const parsed = parse(fen, repairs);
  return parsed.ok ? ok({ position: parsed.value, repairs }) : parsed;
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
