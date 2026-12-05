// Generates the shared TS/Rust test vectors in this folder from chess-core (format: README.md).
// Run from the repo root: `node test-vectors/generate.ts`. Output is deterministic (seeded PRNG,
// no timestamps), so a re-run with no code change produces no diff. Rust checks the same files
// independently with shakmaty: `spikes/0123-chess-core-parity` (and later the #130 CI job).
import { writeFileSync } from "node:fs";
import { chess960Position } from "../packages/chess-core/src/chess960.ts";
import { parseFen, toFen } from "../packages/chess-core/src/fen.ts";
import { repetitionKey } from "../packages/chess-core/src/game.ts";
import { type Move, moveToUci } from "../packages/chess-core/src/move.ts";
import { legalMoves, makeMove } from "../packages/chess-core/src/movegen.ts";
import { CHESS960_PERFT, STANDARD_PERFT } from "../packages/chess-core/src/perft-positions.ts";
import type { Position } from "../packages/chess-core/src/position.ts";
import { isValid } from "../packages/chess-core/src/rules.ts";
import { hashPosition, toHex } from "../packages/chess-core/src/zobrist.ts";
import zobristJson from "../packages/chess-core/test-vectors/zobrist.json" with { type: "json" };

const out = new URL("./", import.meta.url);
const write = (name: string, rows: readonly object[]) =>
  writeFileSync(new URL(name, out), rows.map((r) => JSON.stringify(r)).join("\n") + "\n");

const pos = (fen: string): Position => {
  const r = parseFen(fen);
  if (!r.ok) throw new Error(`bad FEN ${fen}: ${r.error.message}`);
  return r.value;
};

/** Language-neutral move order (see README): (from * 64 + to) * 8 + promotion piece. */
export const canonicalKey = (m: Move): number => (m.from * 64 + m.to) * 8 + (m.promotion ?? 0);
const canonicalMoves = (p: Position): Move[] =>
  legalMoves(p).sort((a, b) => canonicalKey(a) - canonicalKey(b));

const polyglot = (p: Position) => toHex(hashPosition(p));
const legal = (p: Position) => toHex(repetitionKey(p, hashPosition(p)));

// mulberry32, as in chess-core's tests.
function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 1. perft: published node counts. `ci_depth` keeps the CI run short; deeper counts are for
//    occasional deep runs.
const perftCases = [...STANDARD_PERFT, ...CHESS960_PERFT];
write(
  "perft.ndjson",
  perftCases.map((c) => ({
    name: c.name,
    fen: c.fen,
    chess960: CHESS960_PERFT.includes(c),
    ci_depth: Math.min(c.fastDepth, 4),
    nodes: c.nodes,
  })),
);

// 2. fen: the same position spelled three ways must parse to one position. `valid` is
//    isValid(): reachable in a legal game. chess-core parses unreachable positions; shakmaty does not.
const fenSources = [...zobristJson.corpus.map((c) => c.fen), ...perftCases.map((c) => c.fen)];
const fens = [...new Set(fenSources)];
write(
  "fen.ndjson",
  fens.map((fen) => {
    const p = pos(fen);
    return { input: fen, xfen: toFen(p), shredder: toFen(p, "shredder"), valid: isValid(p) };
  }),
);

// 3. zobrist: both hash flavours. The pin cases are where they differ.
const PIN_CASES = [
  // Black just played d7-d5. exd6 e.p. would empty the 5th rank between the king and the rook.
  { name: "ep pseudo-legal only (rank pin)", fen: "8/8/8/K2pP2r/8/8/8/4k3 w - d6 0 2" },
  // White just played d2-d4. The c4 pawn is pinned on the a2-e6 diagonal, so cxd3 e.p. is illegal.
  { name: "ep pseudo-legal only (diagonal pin)", fen: "8/8/4k3/8/2pP4/8/B7/7K b - d3 0 1" },
  { name: "ep legal capture", fen: "k7/8/8/3pP3/8/8/8/K7 w - d6 0 2" },
];
const zobristRows = [
  ...zobristJson.spec.map((c) => ({ name: `polyglot spec: ${c.name}`, fen: c.fen, expect: c.key })),
  ...zobristJson.enPassant.map((c) => ({ name: c.name, fen: c.fen, expect: c.key })),
  ...zobristJson.corpus.map((c, i) => ({ name: `corpus ${i}`, fen: c.fen, expect: c.key })),
  ...PIN_CASES.map((c) => ({ ...c, expect: null })),
];
write(
  "zobrist.ndjson",
  zobristRows.map(({ name, fen, expect }) => {
    const p = pos(fen);
    const row = { name, fen, polyglot: polyglot(p), legal: legal(p) };
    if (expect !== null && expect !== row.polyglot)
      throw new Error(`${name}: TS ${row.polyglot} != ${expect}`);
    return row;
  }),
);

// 4. legal-moves: the full list in canonical order, UCI with king-takes-rook castling.
write(
  "legal-moves.ndjson",
  [...fens, ...PIN_CASES.map((c) => c.fen)].map((fen) => ({
    fen,
    moves: canonicalMoves(pos(fen)).map((m) => moveToUci(m, true)),
  })),
);

// 5. games: random legal games (standard and Chess960 starts). Per ply: the move, its canonical
//    index (the compact encoding #111 will store), and the legal hash after it. `encoded` is the
//    indices as one byte each, in hex.
const rand = rng(0x123);
const games = Array.from({ length: 24 }, (_, g) => {
  const start =
    g % 3 === 2
      ? (chess960Position(Math.floor(rand() * 960)) as Position)
      : pos(toFen(chess960Position(518) as Position));
  let p = start;
  const uci: string[] = [];
  const index: number[] = [];
  const hashes = [legal(p)];
  const plies = 20 + Math.floor(rand() * 100);
  for (let i = 0; i < plies; i++) {
    const moves = canonicalMoves(p);
    if (moves.length === 0) break;
    const k = Math.floor(rand() * moves.length);
    const m = moves[k] as Move;
    uci.push(moveToUci(m, true));
    index.push(k);
    p = makeMove(p, m);
    hashes.push(legal(p));
  }
  const encoded = index.map((i) => i.toString(16).padStart(2, "0")).join("");
  return { id: g, chess960: g % 3 === 2, fen: toFen(start), uci, index, legal: hashes, encoded };
});
write("games.ndjson", games);

console.log(
  `perft ${perftCases.length}, fen ${fens.length}, zobrist ${zobristRows.length}, legal-moves ${fens.length + PIN_CASES.length}, games ${games.length}`,
);
