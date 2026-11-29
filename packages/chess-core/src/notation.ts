// Move notation: SAN, LAN and UCI, in both directions.
//
// Output is strict and canonical (one spelling per move). Input is lenient (see `parseSan`).
// SAN needs the *position* to be read: "Nd2" only names a move once you know which knights can
// reach d2, so parsing is "tokenise, then filter the legal moves", never a context-free grammar.
import { pieceAt } from "./board.ts";
import { castleSquares, type Move, MoveFlag, type PromotionPiece } from "./move.ts";
import { isCheck, legalMoveCount, legalMoves, makeMove } from "./movegen.ts";
import type { Position } from "./position.ts";
import { err, ok, type Result } from "./result.ts";
import { FILE_NAMES, fileOf, rankOf, squareFromName, squareName } from "./square.ts";
import { PieceType } from "./types.ts";

const PIECE_LETTERS = ["", "N", "B", "R", "Q", "K"] as const;
const LETTER_TO_PIECE: Readonly<Record<string, PieceType>> = {
  P: PieceType.Pawn,
  N: PieceType.Knight,
  B: PieceType.Bishop,
  R: PieceType.Rook,
  Q: PieceType.Queen,
  K: PieceType.King,
};
const LETTER_TO_PROMOTION: Readonly<Record<string, PromotionPiece>> = {
  N: PieceType.Knight,
  B: PieceType.Bishop,
  R: PieceType.Rook,
  Q: PieceType.Queen,
};

export type NotationStyle = "san" | "lan";

export interface FormatOptions {
  /** Append `+` / `#`. Default true. Costs one extra move generation per move. */
  readonly suffix?: boolean;
}

function checkSuffix(position: Position, move: Move): string {
  const next = makeMove(position, move);
  if (!isCheck(next)) return "";
  return legalMoveCount(next) === 0 ? "#" : "+";
}

function isCastleKingSide(move: Move): boolean {
  return fileOf(move.to) > fileOf(move.from);
}

/** Smallest from-square hint that tells `move` apart from other legal moves of the same piece. */
function disambiguation(position: Position, move: Move, type: PieceType): string {
  if (type === PieceType.Pawn) return "";
  let clash = false;
  let sameFile = false;
  let sameRank = false;
  for (const other of legalMoves(position)) {
    if (other.to !== move.to || other.from === move.from || other.flag === MoveFlag.Castle)
      continue;
    if (pieceAt(position.board, other.from)?.type !== type) continue;
    clash = true;
    if (fileOf(other.from) === fileOf(move.from)) sameFile = true;
    if (rankOf(other.from) === rankOf(move.from)) sameRank = true;
  }
  if (!clash) return "";
  if (!sameFile) return FILE_NAMES[fileOf(move.from)] as string;
  if (!sameRank) return String(rankOf(move.from) + 1);
  return squareName(move.from);
}

function format(
  position: Position,
  move: Move,
  style: NotationStyle,
  options: FormatOptions,
): string {
  const piece = pieceAt(position.board, move.from);
  if (piece === null || piece.color !== position.turn) {
    throw new RangeError(`no piece of the side to move on ${squareName(move.from)}`);
  }
  const suffix = options.suffix === false ? "" : checkSuffix(position, move);
  if (move.flag === MoveFlag.Castle) return (isCastleKingSide(move) ? "O-O" : "O-O-O") + suffix;

  const capture = move.flag === MoveFlag.EnPassant || pieceAt(position.board, move.to) !== null;
  const dest = squareName(move.to);
  const promo = move.promotion === null ? "" : `=${PIECE_LETTERS[move.promotion]}`;
  const sep = capture ? "x" : "-";
  let text: string;
  if (style === "lan") {
    text = `${PIECE_LETTERS[piece.type]}${squareName(move.from)}${sep}${dest}`;
  } else if (piece.type === PieceType.Pawn) {
    text = capture ? `${FILE_NAMES[fileOf(move.from)]}x${dest}` : dest;
  } else {
    const hint = disambiguation(position, move, piece.type);
    text = `${PIECE_LETTERS[piece.type]}${hint}${capture ? "x" : ""}${dest}`;
  }
  return text + promo + suffix;
}

/** Canonical SAN: minimal disambiguation, `=Q` promotions, `O-O`, `+` / `#`. */
export function moveToSan(position: Position, move: Move, options: FormatOptions = {}): string {
  return format(position, move, "san", options);
}

/** Long algebraic notation with the from-square always spelled out: `Ng1-f3`, `e4xd5`. */
export function moveToLan(position: Position, move: Move, options: FormatOptions = {}): string {
  return format(position, move, "lan", options);
}

export type SanErrorCode = "unparseable" | "illegal" | "ambiguous";

export interface SanError {
  readonly code: SanErrorCode;
  readonly message: string;
  readonly input: string;
  /** For `ambiguous`: every legal move the text could mean. Empty otherwise. */
  readonly candidates: readonly Move[];
}

// piece? from-file? from-rank? separator? destination, then an optional promotion.
const MOVE_RE = /^([NBRQKP])?([a-h])?([1-8])?[x:-]?([a-h][1-8])(?:[=/]?\(?([NBRQnbrq])\)?)?$/;
const CASTLE_RE = /^([O0o])-([O0o])(-([O0o]))?$/;

/** Drop annotations and decorations that do not change which move is meant. */
function normalise(text: string): string {
  return text
    .trim()
    .replace(/\s*e\.?p\.?$/i, "")
    .replace(/[!?]+$/, "")
    .replace(/[+#]+$/, "")
    .replace(/[!?]+$/, "")
    .replace(/[‑–−]/g, "-"); // non-ASCII hyphens that PGN exporters and word processors produce
}

/**
 * Reads a move written in SAN (or LAN) against `position`. Lenient on input: `0-0`, `o-o`,
 * `e8Q`, `e8=Q`, `e8(Q)`, `P` prefix, a spelled-out from-square (`Ng1-f3`, `e2e4`), `x`
 * where it is not needed, missing or wrong `+`/`#`, `!?` annotations, `e.p.`.
 * Strict where it matters: the move must be legal, unambiguous, and a promotion piece is
 * required when a pawn reaches the last rank.
 */
export function parseSan(position: Position, text: string): Result<Move, SanError> {
  const fail = (code: SanErrorCode, message: string, candidates: readonly Move[] = []) =>
    err({ code, message, input: text, candidates }) as Result<never, SanError>;
  const san = normalise(text);
  const legal = legalMoves(position);

  const castle = CASTLE_RE.exec(san);
  if (castle !== null) {
    const long = castle[3] !== undefined;
    const found = legal.filter((m) => m.flag === MoveFlag.Castle && isCastleKingSide(m) === !long);
    return found[0] === undefined
      ? fail("illegal", `${long ? "queen" : "king"}-side castling is not legal here`)
      : ok(found[0]);
  }

  const match = MOVE_RE.exec(san);
  if (match === null) return fail("unparseable", `"${text}" is not move notation`);
  const [, letter, fromFile, fromRank, destName, promoLetter] = match;
  const type = letter === undefined ? PieceType.Pawn : (LETTER_TO_PIECE[letter] as PieceType);
  const to = squareFromName(destName as string) as number;
  const promotion =
    promoLetter === undefined ? null : (LETTER_TO_PROMOTION[promoLetter.toUpperCase()] as number);
  if (promotion !== null && type !== PieceType.Pawn) {
    return fail("unparseable", `only pawns promote: "${text}"`);
  }
  const fileIdx = fromFile === undefined ? -1 : FILE_NAMES.indexOf(fromFile);
  const rankIdx = fromRank === undefined ? -1 : Number(fromRank) - 1;

  const shaped = legal.filter((m) => {
    if (m.flag === MoveFlag.Castle || m.to !== to) return false;
    if (pieceAt(position.board, m.from)?.type !== type) return false;
    if (fileIdx >= 0 && fileOf(m.from) !== fileIdx) return false;
    if (rankIdx >= 0 && rankOf(m.from) !== rankIdx) return false;
    // A bare pawn destination ("e4") is a push; captures always name the file ("exd5").
    if (type === PieceType.Pawn && fileIdx < 0 && fileOf(m.from) !== fileOf(m.to)) return false;
    return true;
  });
  const candidates = shaped.filter((m) => m.promotion === promotion);

  if (candidates.length === 0) {
    if (shaped.length > 0 && promotion === null) {
      return fail("illegal", `"${text}" reaches the last rank: a promotion piece is required`);
    }
    return fail("illegal", `"${text}" is not a legal move in this position`);
  }
  if (candidates.length > 1) {
    const names = candidates.map((m) => moveToSan(position, m)).join(", ");
    return fail("ambiguous", `"${text}" is ambiguous: could be ${names}`, candidates);
  }
  return ok(candidates[0] as Move);
}

export type UciErrorCode = "unparseable" | "illegal";

export interface UciError {
  readonly code: UciErrorCode;
  readonly message: string;
  readonly input: string;
}

export interface UciOptions {
  /**
   * Chess960 mode: castling is king-takes-own-rook (`e1h1`) and nothing else. In standard mode
   * (default) castling is the king's destination (`e1g1`), and king-takes-rook is also accepted.
   */
  readonly chess960?: boolean;
}

const UCI_RE = /^([a-h][1-8])([a-h][1-8])([nbrqNBRQ])?$/;

/**
 * Reads a UCI move (`e2e4`, `e7e8q`, `e1g1`, `e1h1`) against `position`. A plain move wins over a
 * castle read of the same text, which only matters in Chess960 positions where the king's
 * castling destination is next door, e.g. king f1, rook h1 and `f1g1`: use `chess960: true`
 * (`f1h1`) to ask for the castle.
 */
export function parseUci(
  position: Position,
  text: string,
  options: UciOptions = {},
): Result<Move, UciError> {
  const fail = (code: UciErrorCode, message: string) =>
    err({ code, message, input: text }) as Result<never, UciError>;
  const match = UCI_RE.exec(text.trim());
  if (match === null) return fail("unparseable", `"${text}" is not a UCI move`);
  const from = squareFromName(match[1] as string) as number;
  const to = squareFromName(match[2] as string) as number;
  const promotion =
    match[3] === undefined ? null : (LETTER_TO_PROMOTION[match[3].toUpperCase()] as number);
  const legal = legalMoves(position).filter((m) => m.from === from && m.promotion === promotion);

  const plain = legal.find((m) => m.flag !== MoveFlag.Castle && m.to === to);
  if (plain !== undefined) return ok(plain);
  const byRook = legal.find((m) => m.flag === MoveFlag.Castle && m.to === to);
  if (byRook !== undefined) return ok(byRook);
  if (options.chess960 !== true) {
    const byKing = legal.find(
      (m) => m.flag === MoveFlag.Castle && castleSquares(m.from, m.to).king === to,
    );
    if (byKing !== undefined) return ok(byKing);
  }
  return fail("illegal", `"${text}" is not a legal move in this position`);
}
