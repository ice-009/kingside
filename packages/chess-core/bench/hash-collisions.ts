// Zobrist collision measurement. Plays random games, records the incrementally maintained 64-bit
// hash of every position, and compares the number of DISTINCT positions (by an independent
// 128-bit fingerprint of the exact position state) with the number of DISTINCT hashes. Each
// missing hash is one collision: two different positions that the hash cannot tell apart.
// Run: `pnpm --filter @kingside/chess-core hash:collisions [positions]` (default 8,000,000).
import { BOARD_WORDS } from "../src/board.ts";
import { parseFen } from "../src/fen.ts";
import { generate, makeInto, SearchStack } from "../src/movegen.ts";
import { STANDARD_PERFT } from "../src/perft-positions.ts";
import { epHashFileAt, hashPosition } from "../src/zobrist.ts";

declare const performance: { now(): number };
declare const console: { log(message: string): void };
declare const process: { argv: string[] };

const target = Number(process.argv[2] ?? 8_000_000);
const MAX_PLY = 200; // plies per game before restarting
const starts = STANDARD_PERFT.map((c) => {
  const p = parseFen(c.fen);
  if (!p.ok) throw new Error(c.fen);
  return p.value;
});

const hashHi = new Uint32Array(target);
const hashLo = new Uint32Array(target);
const fp = new Uint32Array(target * 4); // 128-bit exact-state fingerprint

// xorshift32: deterministic so the run reproduces.
let rng = 0x9e3779b9;
const rand = (n: number): number => {
  rng ^= rng << 13;
  rng ^= rng >>> 17;
  rng ^= rng << 5;
  return (rng >>> 0) % n;
};

function fingerprint(s: SearchStack, ply: number, out: number): void {
  const SEEDS = [0x243f6a88, 0x85a308d3, 0x13198a2e, 0x03707344];
  const o = ply * BOARD_WORDS;
  // The identity the hash is meant to capture: pieces, side to move, castling rights, and the
  // en-passant file only when it is hashed (Polyglot rule).
  const turn = s.turn[ply] as number;
  const ep = s.ep[ply] as number;
  const epFile = ep < 0 ? 15 : (epHashFileAt(s.boards, o, turn, ep) ?? 15);
  const meta =
    turn |
    (epFile << 1) |
    (((s.castling[ply * 4] as number) + 1) << 5) |
    (((s.castling[ply * 4 + 1] as number) + 1) << 9) |
    (((s.castling[ply * 4 + 2] as number) + 1) << 13) |
    (((s.castling[ply * 4 + 3] as number) + 1) << 17);
  for (let lane = 0; lane < 4; lane++) {
    let h = SEEDS[lane] as number;
    for (let i = 0; i <= BOARD_WORDS; i++) {
      const w = i === BOARD_WORDS ? meta : (s.boards[o + i] as number);
      h = Math.imul(h ^ w, 0x85ebca6b);
      h ^= h >>> 13;
      h = Math.imul(h, 0xc2b2ae35);
      h ^= h >>> 16;
      h = Math.imul(h + lane + 1, 0x9e3779b1);
    }
    fp[out * 4 + lane] = h;
  }
}

const stack = new SearchStack(MAX_PLY + 1);
let n = 0;
let games = 0;
const t0 = performance.now();
while (n < target) {
  const start = starts[games % starts.length];
  if (!start) throw new Error("no start");
  games++;
  stack.load(0, start);
  stack.setHash(0, hashPosition(start));
  for (let ply = 0; ply < MAX_PLY && n < target; ply++) {
    const count = generate(stack, ply);
    if (count === 0) break;
    makeInto(stack, ply, stack.moves[ply * 256 + rand(count)] as number);
    hashHi[n] = stack.hashHi[ply + 1] as number;
    hashLo[n] = stack.hashLo[ply + 1] as number;
    fingerprint(stack, ply + 1, n);
    n++;
  }
}
console.log(
  `played ${n.toLocaleString("en-US")} positions in ${games.toLocaleString("en-US")} games`,
);

function distinct(cmp: (a: number, b: number) => number, eq: (a: number, b: number) => boolean) {
  const idx = new Uint32Array(n);
  for (let i = 0; i < n; i++) idx[i] = i;
  idx.sort(cmp);
  let d = n > 0 ? 1 : 0;
  for (let i = 1; i < n; i++) if (!eq(idx[i - 1] as number, idx[i] as number)) d++;
  return d;
}

const distinctPositions = distinct(
  (a, b) => {
    for (let l = 0; l < 4; l++) {
      const d = (fp[a * 4 + l] as number) - (fp[b * 4 + l] as number);
      if (d !== 0) return d;
    }
    return 0;
  },
  (a, b) => {
    for (let l = 0; l < 4; l++) if (fp[a * 4 + l] !== fp[b * 4 + l]) return false;
    return true;
  },
);
const distinctHashes = distinct(
  (a, b) =>
    (hashHi[a] as number) - (hashHi[b] as number) || (hashLo[a] as number) - (hashLo[b] as number),
  (a, b) => hashHi[a] === hashHi[b] && hashLo[a] === hashLo[b],
);
const collisions = distinctPositions - distinctHashes;
const expected = (distinctPositions * distinctPositions) / 2 ** 65;
console.log(
  `distinct positions (128-bit exact fingerprint): ${distinctPositions.toLocaleString("en-US")}`,
);
console.log(
  `distinct 64-bit hashes:                         ${distinctHashes.toLocaleString("en-US")}`,
);
console.log(`collisions (distinct positions sharing a hash): ${collisions}`);
console.log(`birthday expectation n^2 / 2^65:                ${expected.toExponential(2)}`);
console.log(`total ${((performance.now() - t0) / 1000).toFixed(1)}s`);
