// Polyglot-compatible 64-bit Zobrist hashing. A hash is an XOR of fixed random keys, one per
// "fact" about the position (piece on square, castling right, en-passant file, side to move).
// XOR is commutative, associative and self-inverse (a ^ a = 0), so toggling one fact in or out
// of a position's hash is a single XOR with that fact's key: the O(1) incremental update.
//
// Keys and hashes are 64-bit but live as two uint32 halves (hi, lo), the same no-BigInt rule
// as bitboard.ts. See docs/learn/0013-hashing-for-identity.md.

import { forEachSquare } from "./bitboard.ts";
import type { Board } from "./board.ts";
import type { Position } from "./position.ts";
import { type CastlingRights, Color, type Piece, PieceType, type Square } from "./types.ts";
import { POLYGLOT_HEX, POLYGLOT_KEY_COUNT } from "./zobrist-keys.ts";

/**
 * A 64-bit hash as two unsigned 32-bit halves. A plain `{ hi, lo }` object (rather than one
 * number) is the only exact representation JavaScript can XOR without BigInt: a double holds
 * only 53 exact integer bits. Treat values as immutable. Allocation-sensitive callers (make/
 * unmake) should keep running `hi`/`lo` locals and read raw keys with the `*KeyIndex`
 * functions and `ZOBRIST_KEYS`, which allocate nothing.
 */
export interface Hash64 {
  readonly hi: number;
  readonly lo: number;
}

export const ZERO_HASH: Hash64 = Object.freeze({ hi: 0, lo: 0 });

/** The Polyglot table as interleaved halves: key `i` is `(KEYS[2i], KEYS[2i+1])` = (hi, lo). */
export const ZOBRIST_KEYS: Uint32Array = (() => {
  if (POLYGLOT_HEX.length !== POLYGLOT_KEY_COUNT) {
    throw new Error(`Polyglot table must have 781 keys, got ${POLYGLOT_HEX.length}`);
  }
  const keys = new Uint32Array(POLYGLOT_KEY_COUNT * 2);
  POLYGLOT_HEX.forEach((hex, i) => {
    keys[2 * i] = Number.parseInt(hex.slice(0, 8), 16);
    keys[2 * i + 1] = Number.parseInt(hex.slice(8), 16);
  });
  return keys;
})();

const CASTLE_OFFSET = 768;
const EP_OFFSET = 772;
const TURN_OFFSET = 780;

function keyAt(index: number): Hash64 {
  return { hi: ZOBRIST_KEYS[2 * index] as number, lo: ZOBRIST_KEYS[2 * index + 1] as number };
}

// ---------------------------------------------------------------------------------------
// Key indices (allocation-free access for hot paths)
// ---------------------------------------------------------------------------------------

/**
 * Index into the table for `piece` on `square`. Polyglot's `kind_of_piece` is
 * `2 * pieceType + (white ? 1 : 0)` (black pawn 0, white pawn 1, black knight 2, ... white
 * king 11); our PieceType order (pawn..king) matches Polyglot's, and our a1 = 0 square numbering
 * equals `8 * row + file`, so the offset is `64 * kind + square`.
 */
export function pieceKeyIndex(piece: Piece, square: Square): number {
  return 64 * (2 * piece.type + (piece.color === Color.White ? 1 : 0)) + square;
}

/** Index of one castling flag. `kingSide` true = Polyglot "short". Order: Ws, Wl, Bs, Bl. */
export function castlingKeyIndex(color: Color, kingSide: boolean): number {
  return CASTLE_OFFSET + 2 * color + (kingSide ? 0 : 1);
}

export function epKeyIndex(file: number): number {
  return EP_OFFSET + file;
}

export const TURN_KEY_INDEX = TURN_OFFSET;

// ---------------------------------------------------------------------------------------
// XOR-delta helpers: each returns the key to XOR into a hash to toggle that fact.
// ---------------------------------------------------------------------------------------

/** Key for `piece` standing on `square`. XOR it in to add the piece and again to remove it. */
export function hashPiece(piece: Piece, square: Square): Hash64 {
  return keyAt(pieceKeyIndex(piece, square));
}

/**
 * XOR of the keys for every castling right in `rights`. Hash a rights *change* with
 * `xorHash(hashCastling(before), hashCastling(after))`: rights that did not change cancel.
 *
 * Standard chess follows Polyglot exactly (white short, white long, black short, black long).
 * Polyglot has no Chess960 specification; Kingside's choice is that the right of the rook on the
 * king's right ("kingSide") uses the "short" key and the other the "long" key, whatever file the
 * rook is on. That keeps every standard position's hash identical to Polyglot's, and a 960
 * position's hash still differs from every other 960 start because the piece keys differ.
 * Known limitation: two positions that differ only in WHICH rook of a side retains its right
 * (for example X-FEN `Cc` versus `Aa` with rooks on a and c) hash equal. Callers that need
 * exact identity verify candidates anyway (README, "Zobrist hashing").
 */
export function hashCastling(rights: CastlingRights): Hash64 {
  let hi = 0;
  let lo = 0;
  const add = (color: Color, kingSide: boolean): void => {
    const i = castlingKeyIndex(color, kingSide);
    hi ^= ZOBRIST_KEYS[2 * i] as number;
    lo ^= ZOBRIST_KEYS[2 * i + 1] as number;
  };
  if (rights.white.kingSide !== null) add(Color.White, true);
  if (rights.white.queenSide !== null) add(Color.White, false);
  if (rights.black.kingSide !== null) add(Color.Black, true);
  if (rights.black.queenSide !== null) add(Color.Black, false);
  return { hi: hi >>> 0, lo: lo >>> 0 };
}

/** Key for "en-passant file `file` (0 = a) is capturable". Use with `epHashFile`. */
export function hashEpFile(file: number): Hash64 {
  return keyAt(epKeyIndex(file));
}

/** The "White to move" key. Black to move contributes nothing, so a move toggles this key. */
export function hashSide(): Hash64 {
  return keyAt(TURN_KEY_INDEX);
}

export function xorHash(a: Hash64, b: Hash64): Hash64 {
  return { hi: (a.hi ^ b.hi) >>> 0, lo: (a.lo ^ b.lo) >>> 0 };
}

export function hashEquals(a: Hash64, b: Hash64): boolean {
  return a.hi === b.hi && a.lo === b.lo;
}

// ---------------------------------------------------------------------------------------
// En passant (Polyglot semantics)
// ---------------------------------------------------------------------------------------

/**
 * The file to hash for the en-passant square, or null when it must not be hashed.
 *
 * The Polyglot spec: the ep file is hashed only if the side to move has a pawn *adjacent* to the
 * pawn that just double-pushed (so a capture is pseudo-legally possible). Whether that capture
 * would be legal (pinned capturer, discovered check) is explicitly irrelevant. FEN, by contrast,
 * records the target square after every double push. This function needs only the board, so
 * make-move code can call it without building a Position.
 *
 * The side to move owns the capturer: White to move means ep square on rank 6 and White pawns
 * on rank 5 (squares epSquare - 8 +/- 1); Black to move mirrors that on rank 4.
 */
export function epHashFile(board: Board, turn: Color, epSquare: Square | null): number | null {
  if (epSquare === null) return null;
  return epHashFileAt(board, 0, turn, epSquare);
}

/**
 * `epHashFile` for a board that lives inside a larger array starting at word `offset` (a
 * `SearchStack` slot), with a plain square (no null, so no boxing in the hot path).
 */
export function epHashFileAt(
  words: Uint32Array,
  offset: number,
  turn: number,
  epSquare: Square,
): number | null {
  const file = epSquare & 7;
  const pawnSquare = turn === Color.White ? epSquare - 8 : epSquare + 8;
  const base = offset + (turn * 6 + PieceType.Pawn) * 2;
  const half = pawnSquare >= 32 ? 1 : 0;
  const word = words[base + half] as number;
  const at = (sq: Square): boolean => ((word >>> (sq & 31)) & 1) === 1;
  if (file > 0 && at(pawnSquare - 1)) return file;
  if (file < 7 && at(pawnSquare + 1)) return file;
  return null;
}

// ---------------------------------------------------------------------------------------
// Full hash
// ---------------------------------------------------------------------------------------

/**
 * Hash of a whole position, computed from scratch (O(pieces)). Pure. `makeInto` in movegen.ts
 * maintains the same value incrementally; a property test keeps the two in agreement.
 */
export function hashPosition(position: Position): Hash64 {
  const { board } = position;
  let hi = 0;
  let lo = 0;
  for (let color = 0; color < 2; color++) {
    for (let type = 0; type < 6; type++) {
      const kind = 2 * type + (color === Color.White ? 1 : 0);
      const slot = (color * 6 + type) * 2;
      forEachSquare(board[slot] as number, board[slot + 1] as number, (sq) => {
        const i = 2 * (64 * kind + sq);
        hi ^= ZOBRIST_KEYS[i] as number;
        lo ^= ZOBRIST_KEYS[i + 1] as number;
      });
    }
  }
  const castle = hashCastling(position.castling);
  hi ^= castle.hi;
  lo ^= castle.lo;
  const file = epHashFile(board, position.turn, position.epSquare);
  if (file !== null) {
    hi ^= ZOBRIST_KEYS[2 * epKeyIndex(file)] as number;
    lo ^= ZOBRIST_KEYS[2 * epKeyIndex(file) + 1] as number;
  }
  if (position.turn === Color.White) {
    hi ^= ZOBRIST_KEYS[2 * TURN_KEY_INDEX] as number;
    lo ^= ZOBRIST_KEYS[2 * TURN_KEY_INDEX + 1] as number;
  }
  return { hi: hi >>> 0, lo: lo >>> 0 };
}

// ---------------------------------------------------------------------------------------
// Text and interop forms
// ---------------------------------------------------------------------------------------

const hex8 = (n: number): string => n.toString(16).padStart(8, "0");

/** Canonical text form: 16 lowercase hex digits (APIs, logs, database keys). */
export function toHex(hash: Hash64): string {
  return hex8(hash.hi) + hex8(hash.lo);
}

/** Parses the canonical 16-digit hex form (either case); null if malformed. */
export function hashFromHex(hex: string): Hash64 | null {
  if (!/^[0-9a-fA-F]{16}$/.test(hex)) return null;
  return { hi: Number.parseInt(hex.slice(0, 8), 16), lo: Number.parseInt(hex.slice(8), 16) };
}

/** Interop with BigInt-based code (Postgres bigint bindings, Rust u64 JSON). Not for hot paths. */
export function toBigInt(hash: Hash64): bigint {
  return (BigInt(hash.hi) << 32n) | BigInt(hash.lo);
}

export function hashFromBigInt(value: bigint): Hash64 {
  const v = BigInt.asUintN(64, value);
  return { hi: Number(v >> 32n), lo: Number(v & 0xffffffffn) };
}
