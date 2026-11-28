// Precomputed attack data for move generation. Every "set of squares" is a (lo, hi) pair of
// uint32 words stored at `[sq * 2]` and `[sq * 2 + 1]` (or `[(a * 64 + b) * 2]` for square pairs),
// the same split as board.ts. Tables are built once at module load (about 1 ms).
//
// Leapers (knight, king, pawn) are a single table lookup. Sliders use the *classical ray*
// approach: for each of 8 directions keep an empty-board ray per square; the first blocker on a
// ray is found with a bit scan (lowest bit for rays that go toward higher squares, highest bit
// for the others) and everything beyond it is cut off with the blocker's own ray. See
// docs/learn/0012 for why we did not use magic bitboards.

import { bit, lsb32 } from "./bitboard.ts";
import { Color } from "./types.ts";

// Directions ordered so that 0..3 move toward higher square numbers and 4..7 toward lower ones.
const DF = [0, 1, 1, -1, 0, -1, -1, 1] as const; // N NE E NW S SW W SE
const DR = [1, 1, 0, 1, -1, -1, 0, -1] as const;
const ROOK_DIRS = [0, 2, 4, 6] as const;
const BISHOP_DIRS = [1, 3, 5, 7] as const;

function add(table: Uint32Array, index: number, square: number): void {
  const i = index * 2 + (square >> 5);
  table[i] = ((table[i] as number) | bit(square)) >>> 0;
}

function orInto(table: Uint32Array, i: number, value: number): void {
  table[i] = ((table[i] as number) | value) >>> 0;
}

function onBoard(f: number, r: number): boolean {
  return f >= 0 && f < 8 && r >= 0 && r < 8;
}

/** KNIGHT[sq * 2 + half]: squares a knight on `sq` attacks. */
export const KNIGHT = new Uint32Array(128);
/** KING[sq * 2 + half]: squares a king on `sq` attacks. */
export const KING = new Uint32Array(128);
/** PAWN[color * 128 + sq * 2 + half]: squares a pawn of `color` on `sq` attacks (captures only). */
export const PAWN = new Uint32Array(256);
/** RAYS[(dir * 64 + sq) * 2 + half]: empty-board ray from `sq` in direction `dir`, excluding `sq`. */
export const RAYS = new Uint32Array(8 * 128);
/** BETWEEN[(a * 64 + b) * 2 + half]: squares strictly between a and b when aligned, else empty. */
export const BETWEEN = new Uint32Array(64 * 64 * 2);
/** LINE[(a * 64 + b) * 2 + half]: the whole rank/file/diagonal through a and b, else empty. */
export const LINE = new Uint32Array(64 * 64 * 2);
/** ROOK_RAYS / BISHOP_RAYS[sq * 2 + half]: union of the empty-board rays of that slider. */
export const ROOK_RAYS = new Uint32Array(128);
export const BISHOP_RAYS = new Uint32Array(128);

const KNIGHT_DELTAS = [
  [1, 2],
  [2, 1],
  [2, -1],
  [1, -2],
  [-1, -2],
  [-2, -1],
  [-2, 1],
  [-1, 2],
] as const;

for (let sq = 0; sq < 64; sq++) {
  const f = sq & 7;
  const r = sq >> 3;
  for (const [df, dr] of KNIGHT_DELTAS) {
    if (onBoard(f + df, r + dr)) add(KNIGHT, sq, (r + dr) * 8 + f + df);
  }
  for (let d = 0; d < 8; d++) {
    const df = DF[d] as number;
    const dr = DR[d] as number;
    if (onBoard(f + df, r + dr)) add(KING, sq, (r + dr) * 8 + f + df);
    for (let nf = f + df, nr = r + dr; onBoard(nf, nr); nf += df, nr += dr) {
      add(RAYS, d * 64 + sq, nr * 8 + nf);
    }
  }
  for (const df of [-1, 1]) {
    if (onBoard(f + df, r + 1)) add(PAWN, Color.White * 64 + sq, (r + 1) * 8 + f + df);
    if (onBoard(f + df, r - 1)) add(PAWN, Color.Black * 64 + sq, (r - 1) * 8 + f + df);
  }
  for (const d of ROOK_DIRS) {
    orInto(ROOK_RAYS, sq * 2, RAYS[(d * 64 + sq) * 2] as number);
    orInto(ROOK_RAYS, sq * 2 + 1, RAYS[(d * 64 + sq) * 2 + 1] as number);
  }
  for (const d of BISHOP_DIRS) {
    orInto(BISHOP_RAYS, sq * 2, RAYS[(d * 64 + sq) * 2] as number);
    orInto(BISHOP_RAYS, sq * 2 + 1, RAYS[(d * 64 + sq) * 2 + 1] as number);
  }
}

// BETWEEN and LINE: walk each ray from `a`; every square `b` on it is aligned with `a`.
for (let a = 0; a < 64; a++) {
  const af = a & 7;
  const ar = a >> 3;
  for (let d = 0; d < 8; d++) {
    const df = DF[d] as number;
    const dr = DR[d] as number;
    const opposite = (d + 4) & 7;
    let between: number[] = [];
    for (let nf = af + df, nr = ar + dr; onBoard(nf, nr); nf += df, nr += dr) {
      const b = nr * 8 + nf;
      for (const s of between) add(BETWEEN, a * 64 + b, s);
      between = [...between, b];
      // Whole line = ray(a, d) + a + ray(a, opposite).
      add(LINE, a * 64 + b, a);
      for (let h = 0; h < 2; h++) {
        const i = (a * 64 + b) * 2 + h;
        LINE[i] =
          ((LINE[i] as number) |
            (RAYS[(d * 64 + a) * 2 + h] as number) |
            (RAYS[(opposite * 64 + a) * 2 + h] as number)) >>>
          0;
      }
    }
  }
}

/** Result buffer of the slider functions: `OUT[0]` = lo word, `OUT[1]` = hi word. */
export const OUT = new Uint32Array(2);

function ray(dir: number, sq: number, occLo: number, occHi: number): void {
  const i = (dir * 64 + sq) * 2;
  let lo = RAYS[i] as number;
  let hi = RAYS[i + 1] as number;
  const blockLo = lo & occLo;
  const blockHi = hi & occHi;
  if (blockLo !== 0 || blockHi !== 0) {
    let blocker: number;
    if (dir < 4) blocker = blockLo !== 0 ? lsb32(blockLo) : 32 + lsb32(blockHi);
    else blocker = blockHi !== 0 ? 63 - Math.clz32(blockHi) : 31 - Math.clz32(blockLo);
    const j = (dir * 64 + blocker) * 2;
    lo &= ~(RAYS[j] as number);
    hi &= ~(RAYS[j + 1] as number);
  }
  OUT[0] = (OUT[0] as number) | lo;
  OUT[1] = (OUT[1] as number) | hi;
}

/** Writes the squares a rook on `sq` attacks, given occupancy, into `OUT` (blockers included). */
export function rookAttacks(sq: number, occLo: number, occHi: number): void {
  OUT[0] = 0;
  OUT[1] = 0;
  ray(0, sq, occLo, occHi);
  ray(2, sq, occLo, occHi);
  ray(4, sq, occLo, occHi);
  ray(6, sq, occLo, occHi);
}

/** Writes the squares a bishop on `sq` attacks, given occupancy, into `OUT`. */
export function bishopAttacks(sq: number, occLo: number, occHi: number): void {
  OUT[0] = 0;
  OUT[1] = 0;
  ray(1, sq, occLo, occHi);
  ray(3, sq, occLo, occHi);
  ray(5, sq, occLo, occHi);
  ray(7, sq, occLo, occHi);
}

/** Queen = rook | bishop. */
export function queenAttacks(sq: number, occLo: number, occHi: number): void {
  rookAttacks(sq, occLo, occHi);
  const lo = OUT[0] as number;
  const hi = OUT[1] as number;
  bishopAttacks(sq, occLo, occHi);
  OUT[0] = (OUT[0] as number) | lo;
  OUT[1] = (OUT[1] as number) | hi;
}
