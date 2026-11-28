// Micro-benchmarks behind docs/learn/0008. Run: `pnpm --filter @kingside/chess-core bench`
// (plain `node bench/bitboard-bench.ts`; Node strips the types, no framework needed).
// Part 1 compares four ways to hold a 64-bit bitboard in JS on the same job (a 3-step "north fill"
// with a blocker mask, then popcount, over 1024 boards). Part 2 compares mailbox and bitboard
// knight-move counting on 1024 random positions.
import { popcount32 } from "../src/bitboard.ts";

declare const performance: { now(): number };
declare const console: { log(message: string): void };

const results: {
  group: string;
  name: string;
  nsPerBoard: number;
  opsPerSec: number;
  check: number;
}[] = [];
let group = "";
function describe(name: string, body: () => void): void {
  group = name;
  body();
}
/** Warm up 300 ms, then run for 1 s of wall time; report the mean time per call. */
function bench(name: string, fn: () => number): void {
  const until = (ms: number) => {
    const start = performance.now();
    let runs = 0;
    let check = 0;
    while (performance.now() - start < ms) {
      check = fn();
      runs++;
    }
    return { runs, elapsed: performance.now() - start, check };
  };
  until(300);
  const { runs, elapsed, check } = until(1000);
  results.push({
    group,
    name,
    nsPerBoard: Math.round((((elapsed / runs) * 1e6) / N) * 10) / 10,
    opsPerSec: Math.round((runs / elapsed) * 1000),
    check,
  });
}

const N = 1024;
function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(42);
const word = () => (rand() * 4294967296) >>> 0;

const lo = new Uint32Array(N).map(word);
const hi = new Uint32Array(N).map(word);
const blockLo = new Uint32Array(N).map(word);
const blockHi = new Uint32Array(N).map(word);
const big = new BigUint64Array(N);
const bigBlock = new BigUint64Array(N);
for (let i = 0; i < N; i++) {
  big[i] = (BigInt(hi[i] as number) << 32n) | BigInt(lo[i] as number);
  bigBlock[i] = (BigInt(blockHi[i] as number) << 32n) | BigInt(blockLo[i] as number);
}
const pairs = new Uint32Array(N * 2); // interleaved lo, hi
const pairBlock = new Uint32Array(N * 2);
for (let i = 0; i < N; i++) {
  pairs[2 * i] = lo[i] as number;
  pairs[2 * i + 1] = hi[i] as number;
  pairBlock[2 * i] = blockLo[i] as number;
  pairBlock[2 * i + 1] = blockHi[i] as number;
}
const plainBig: bigint[] = Array.from(big);
const MASK64 = (1n << 64n) - 1n;

describe("64-bit bitboard: north fill x3 + popcount over 1024 boards", () => {
  bench("BigInt values in a plain bigint[]", () => {
    let total = 0;
    for (let i = 0; i < N; i++) {
      const free = ~(bigBlock[i] as bigint) & MASK64;
      let x = plainBig[i] as bigint;
      for (let k = 0; k < 3; k++) x |= (x << 8n) & MASK64 & free;
      total += popcount32(Number(x & 0xffffffffn)) + popcount32(Number(x >> 32n));
    }
    return total;
  });

  bench("BigUint64Array storage, BigInt math", () => {
    const out = new BigUint64Array(N);
    let total = 0;
    for (let i = 0; i < N; i++) {
      const free = ~(bigBlock[i] as bigint) & MASK64;
      let x = big[i] as bigint;
      for (let k = 0; k < 3; k++) x |= (x << 8n) & MASK64 & free;
      out[i] = x;
    }
    for (let i = 0; i < N; i++) {
      const x = out[i] as bigint;
      total += popcount32(Number(x & 0xffffffffn)) + popcount32(Number(x >> 32n));
    }
    return total;
  });

  bench("two uint32 halves in local numbers", () => {
    let total = 0;
    for (let i = 0; i < N; i++) {
      const freeLo = ~(blockLo[i] as number) >>> 0;
      const freeHi = ~(blockHi[i] as number) >>> 0;
      let l = lo[i] as number;
      let h = hi[i] as number;
      for (let k = 0; k < 3; k++) {
        const nl = (l << 8) >>> 0;
        const nh = ((h << 8) | (l >>> 24)) >>> 0;
        l = (l | (nl & freeLo)) >>> 0;
        h = (h | (nh & freeHi)) >>> 0;
      }
      total += popcount32(l) + popcount32(h);
    }
    return total;
  });

  bench("Uint32Array interleaved pairs, in place", () => {
    const work = new Uint32Array(pairs); // copy so every run does the same work
    let total = 0;
    for (let i = 0; i < N; i++) {
      const freeLo = ~(pairBlock[2 * i] as number) >>> 0;
      const freeHi = ~(pairBlock[2 * i + 1] as number) >>> 0;
      for (let k = 0; k < 3; k++) {
        const l = work[2 * i] as number;
        const h = work[2 * i + 1] as number;
        work[2 * i] = l | (((l << 8) >>> 0) & freeLo);
        work[2 * i + 1] = h | ((((h << 8) | (l >>> 24)) >>> 0) & freeHi);
      }
      total += popcount32(work[2 * i] as number) + popcount32(work[2 * i + 1] as number);
    }
    return total;
  });
});

// ---- Part 2: mailbox vs bitboard, counting knight moves ----
const KNIGHT_OFFSETS = [
  [1, 2],
  [2, 1],
  [2, -1],
  [1, -2],
  [-1, -2],
  [-2, -1],
  [-2, 1],
  [-1, 2],
] as const;

// Precomputed knight attack (lo, hi) per square.
const knightLo = new Uint32Array(64);
const knightHi = new Uint32Array(64);
for (let sq = 0; sq < 64; sq++) {
  for (const [df, dr] of KNIGHT_OFFSETS) {
    const f = (sq & 7) + df;
    const r = (sq >> 3) + dr;
    if (f < 0 || f > 7 || r < 0 || r > 7) continue;
    const t = r * 8 + f;
    if (t < 32) knightLo[sq] = ((knightLo[sq] as number) | (1 << t)) >>> 0;
    else knightHi[sq] = ((knightHi[sq] as number) | (1 << (t - 32))) >>> 0;
  }
}

// 1024 random positions: 8 white knights-or-others; `own` occupancy random ~25% dense.
const knights = new Uint32Array(N * 2);
const own = new Uint32Array(N * 2);
const mailboxes = new Int8Array(N * 64); // 0 empty, 1 own knight, 2 other own piece
for (let i = 0; i < N; i++) {
  for (let sq = 0; sq < 64; sq++) {
    if (rand() < 0.25) {
      const isKnight = rand() < 0.2;
      mailboxes[i * 64 + sq] = isKnight ? 1 : 2;
      const half = sq < 32 ? 0 : 1;
      const b = (1 << (sq & 31)) >>> 0;
      own[2 * i + half] = ((own[2 * i + half] as number) | b) >>> 0;
      if (isKnight) knights[2 * i + half] = ((knights[2 * i + half] as number) | b) >>> 0;
    }
  }
}

describe("knight move count (pseudo-legal, no captures filter) over 1024 positions", () => {
  bench("mailbox: 8 offsets with file/rank bounds checks", () => {
    let total = 0;
    for (let i = 0; i < N; i++) {
      const base = i * 64;
      for (let sq = 0; sq < 64; sq++) {
        if (mailboxes[base + sq] !== 1) continue;
        for (let d = 0; d < 8; d++) {
          const o = KNIGHT_OFFSETS[d] as readonly [number, number];
          const f = (sq & 7) + o[0];
          const r = (sq >> 3) + o[1];
          if (f < 0 || f > 7 || r < 0 || r > 7) continue;
          if (mailboxes[base + r * 8 + f] === 0) total++;
        }
      }
    }
    return total;
  });

  bench("bitboard: table lookup, mask own pieces, popcount", () => {
    let total = 0;
    for (let i = 0; i < N; i++) {
      const ownLo = own[2 * i] as number;
      const ownHi = own[2 * i + 1] as number;
      let kl = knights[2 * i] as number;
      let kh = knights[2 * i + 1] as number;
      while (kl !== 0) {
        const sq = 31 - Math.clz32(kl & -kl);
        kl = (kl & (kl - 1)) >>> 0;
        total += popcount32(((knightLo[sq] as number) & ~ownLo) >>> 0);
        total += popcount32(((knightHi[sq] as number) & ~ownHi) >>> 0);
      }
      while (kh !== 0) {
        const sq = 32 + 31 - Math.clz32(kh & -kh);
        kh = (kh & (kh - 1)) >>> 0;
        total += popcount32(((knightLo[sq] as number) & ~ownLo) >>> 0);
        total += popcount32(((knightHi[sq] as number) & ~ownHi) >>> 0);
      }
    }
    return total;
  });
});

// Every variant in a group must compute the same answer, otherwise the comparison is meaningless.
for (const g of new Set(results.map((r) => r.group))) {
  const checks = new Set(results.filter((r) => r.group === g).map((r) => r.check));
  if (checks.size !== 1) throw new Error(`variants disagree in "${g}": ${[...checks].join(", ")}`);
}
let printed = "";
for (const r of results) {
  if (r.group !== printed) console.log(`\n${r.group}`);
  printed = r.group;
  console.log(
    `  ${r.name.padEnd(55)} ${String(r.nsPerBoard).padStart(8)} ns/board ${String(r.opsPerSec).padStart(9)} runs/s`,
  );
}
