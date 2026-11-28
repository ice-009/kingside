// 64-bit bitboards as two unsigned 32-bit halves: `lo` holds squares 0..31 (a1..h4) and `hi`
// holds squares 32..63 (a5..h8). JavaScript bitwise operators work on 32 bits, so this keeps
// every operation in fast int32/uint32 machine arithmetic and never allocates a BigInt.
// See docs/learn/0008 for the benchmark behind that choice. `>>> 0` turns a signed result back
// into an unsigned number so halves compare and hash consistently.

/** Mask for one square within its half. Pair with `isHigh(square)` to pick lo or hi. */
export function bit(square: number): number {
  return (1 << (square & 31)) >>> 0;
}

export function isHigh(square: number): boolean {
  return square >= 32;
}

/** Number of set bits in a 32-bit word (SWAR popcount). */
export function popcount32(x: number): number {
  let v = x - ((x >>> 1) & 0x55555555);
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (Math.imul((v + (v >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24) & 63;
}

/** Index (0..31) of the lowest set bit; the word must be non-zero. */
export function lsb32(x: number): number {
  return 31 - Math.clz32(x & -x);
}

/** Calls `fn(square)` for each set bit of the (lo, hi) pair, lowest square first. */
export function forEachSquare(lo: number, hi: number, fn: (square: number) => void): void {
  let w = lo;
  while (w !== 0) {
    fn(lsb32(w));
    w = (w & (w - 1)) >>> 0;
  }
  w = hi;
  while (w !== 0) {
    fn(32 + lsb32(w));
    w = (w & (w - 1)) >>> 0;
  }
}
