// TypeScript side of the #123 spike: chess-core natively vs shakmaty compiled to WASM, in Node.
// Usage (from the repo root):
//   node spikes/0123-chess-core-parity/bench.ts <games.pgn> <games> <spike.wasm> [<spike-opt-s.wasm>]
//   node spikes/0123-chess-core-parity/bench.ts cold-ts | cold-wasm <spike.wasm>
// See README.md for how to build the .wasm files and get the PGN sample.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

const args = process.argv.slice(2);
const encoder = new TextEncoder();
const here = new URL("./", import.meta.url);
const core = new URL("../../packages/chess-core/src/", import.meta.url);

/** Module import time in a fresh process: what a page pays before the first call. */
if (args[0] === "cold-ts") {
  const t = performance.now();
  const fen = await import(new URL("fen.ts", core).href);
  const movegen = await import(new URL("movegen.ts", core).href);
  movegen.legalMoves(
    fen.parseFen("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1").value,
  );
  console.log((performance.now() - t).toFixed(1));
  process.exit(0);
}
if (args[0] === "cold-wasm") {
  const t = performance.now();
  const { instance } = await WebAssembly.instantiate(readFileSync(args[1] as string), {});
  const w = instance.exports as unknown as Wasm;
  call(w, "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", (p, n) =>
    w.legal_move_count(p, n),
  );
  console.log((performance.now() - t).toFixed(1));
  process.exit(0);
}

interface Wasm {
  memory: WebAssembly.Memory;
  alloc(len: number): number;
  dealloc(ptr: number, len: number): void;
  perft(ptr: number, len: number, depth: number): bigint;
  legal_move_count(ptr: number, len: number): number;
  replay(ptr: number, len: number, maxGames: number): number;
  last(i: number): bigint;
}

/** Copy bytes into WASM memory, call, free: the boundary cost every call pays. */
function call<T>(w: Wasm, input: string | Uint8Array, f: (ptr: number, len: number) => T): T {
  const bytes = typeof input === "string" ? encoder.encode(input) : input;
  const ptr = w.alloc(bytes.length);
  new Uint8Array(w.memory.buffer, ptr, bytes.length).set(bytes);
  try {
    return f(ptr, bytes.length);
  } finally {
    w.dealloc(ptr, bytes.length);
  }
}

function time<T>(label: string, f: () => T): T {
  const t = performance.now();
  const v = f();
  console.log(`${label.padEnd(44)} ${(performance.now() - t).toFixed(1).padStart(9)} ms`);
  return v;
}

const [pgnPath, gamesArg, wasmPath, smallWasmPath] = args as [string, string, string, string?];
const maxGames = Number(gamesArg);
const { parseFen } = await import(new URL("fen.ts", core).href);
const { legalMoves } = await import(new URL("movegen.ts", core).href);
const { perft } = await import(new URL("perft.ts", core).href);
const { movesEqual } = await import(new URL("move.ts", core).href);
const { repetitionKey } = await import(new URL("game.ts", core).href);
const { hashPosition } = await import(new URL("zobrist.ts", core).href);
const { parsePgn } = await import(new URL("pgn/index.ts", core).href);

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const KIWI = "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1";
const fens = readFileSync(new URL("fens.txt", here), "utf8").trim().split("\n");
// Only the first maxGames games of the file, cut at a game boundary.
const text = readFileSync(pgnPath, "utf8");
const starts = [...text.matchAll(/^\[Event /gm)].map((m) => m.index ?? 0);
const pgn = text.slice(0, starts[maxGames] ?? text.length);
const pgnBytes = encoder.encode(pgn);

// ---- 64-bit fold identical to the Rust `fold`, so the two checksums can be compared.
const MASK = (1n << 64n) - 1n;
const fold = (acc: bigint, v: bigint) => ((acc ^ v) * 0x100000001b3n) & MASK;
const h64 = (h: { hi: number; lo: number }) => (BigInt(h.hi) << 32n) | BigInt(h.lo);

console.log("== chess-core (TypeScript, Node)");
time("perft start d5", () => perft(parseFen(START).value, 5));
time("perft kiwipete d4", () => perft(parseFen(KIWI).value, 4));
const parsed = time(`parsePgn ${maxGames} games (full tree)`, () => parsePgn(pgn));
type Node = { position: unknown; move: unknown; children: Node[] };
const values: bigint[] = [];
time("replay mainlines: canonical index + hash", () => {
  for (const g of parsed.games) {
    if (!g.ok || g.value.headers.FEN !== undefined) continue;
    let node: Node = g.value.root;
    values.push(h64(repetitionKey(node.position, hashPosition(node.position))));
    for (let child = node.children[0]; child !== undefined; child = node.children[0]) {
      const moves = legalMoves(node.position).sort(
        (a: Move, b: Move) =>
          (a.from * 64 + a.to) * 8 +
          (a.promotion ?? 0) -
          ((b.from * 64 + b.to) * 8 + (b.promotion ?? 0)),
      );
      values.push(BigInt(moves.findIndex((m: Move) => movesEqual(m, child.move))));
      values.push(h64(repetitionKey(child.position, hashPosition(child.position))));
      node = child;
    }
  }
});
type Move = { from: number; to: number; promotion: number | null };
// Rust folds start hash, then (index, hash) per ply: the same order as `values`.
const tsChecksum = values.reduce(fold, 0n);
time("legalMoves x 100k (parseFen + generate)", () => {
  let total = 0;
  for (let i = 0; i < 100_000; i++)
    total += legalMoves(parseFen(fens[i % fens.length]).value).length;
  return total;
});

for (const [label, path] of [
  ["shakmaty (WASM, opt-level 3)", wasmPath],
  ["shakmaty (WASM, opt-level s)", smallWasmPath],
] as const) {
  if (path === undefined) continue;
  const bytes = readFileSync(path);
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const w = instance.exports as unknown as Wasm;
  console.log(
    `== ${label}: ${(bytes.length / 1024).toFixed(0)} KiB, ${(gzipSync(bytes, { level: 9 }).length / 1024).toFixed(0)} KiB gzip`,
  );
  time("perft start d5", () => call(w, START, (p, n) => w.perft(p, n, 5)));
  time("perft kiwipete d4", () => call(w, KIWI, (p, n) => w.perft(p, n, 4)));
  const games = time(`replay ${maxGames} games: parse + index + hash`, () =>
    call(w, pgnBytes, (p, n) => w.replay(p, n, maxGames)),
  );
  const checksum = w.last(1);
  console.log(
    `  games ${games}, plies ${w.last(0)}, hash flavours differ at ${w.last(2)} positions, max legal moves ${w.last(3)}`,
  );
  console.log(
    `  checksum ${checksum === tsChecksum ? "MATCHES" : "DIFFERS FROM"} chess-core (${checksum.toString(16)})`,
  );
  time("legal_move_count x 100k (FEN copied in)", () => {
    let total = 0;
    for (let i = 0; i < 100_000; i++)
      total += call(w, fens[i % fens.length] as string, (p, n) => w.legal_move_count(p, n));
    return total;
  });
}

console.log("== cold start, median of 5 fresh processes (import or instantiate + first call)");
const median = (xs: number[]) => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const self = new URL(import.meta.url).pathname;
for (const [label, extra] of [
  ["chess-core", ["cold-ts"]],
  ["shakmaty WASM", ["cold-wasm", wasmPath]],
] as const) {
  const runs = Array.from({ length: 5 }, () =>
    Number(execFileSync("node", [self, ...extra], { encoding: "utf8" })),
  );
  console.log(`${label.padEnd(44)} ${median(runs)?.toFixed(1).padStart(9)} ms`);
}
