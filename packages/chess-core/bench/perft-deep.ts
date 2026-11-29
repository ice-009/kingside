// Deep perft: every reference count we have, to full depth, plus a nodes-per-second report.
// Run: `pnpm --filter @kingside/chess-core perft:deep` (about a minute; not part of CI).
// Exits with status 1 when any count differs from the published number.
import { parseFen } from "../src/fen.ts";
import { perft } from "../src/perft.ts";
import { CHESS960_PERFT, STANDARD_PERFT } from "../src/perft-positions.ts";

declare const performance: { now(): number };
declare const console: { log(message: string): void };
declare const process: { exitCode?: number };

const fmt = (n: number): string => n.toLocaleString("en-US");
let failures = 0;
let totalNodes = 0;
let totalMs = 0;

for (const c of [...STANDARD_PERFT, ...CHESS960_PERFT]) {
  const parsed = parseFen(c.fen);
  if (!parsed.ok) throw new Error(`bad FEN in ${c.name}: ${c.fen}`);
  for (let depth = Math.max(1, c.fastDepth); depth <= c.nodes.length; depth++) {
    const expected = c.nodes[depth - 1] as number;
    const start = performance.now();
    const actual = perft(parsed.value, depth);
    const ms = performance.now() - start;
    totalNodes += actual;
    totalMs += ms;
    const status = actual === expected ? "ok" : `FAIL (expected ${fmt(expected)})`;
    if (actual !== expected) failures++;
    console.log(
      `${c.name.padEnd(46)} d${depth} ${fmt(actual).padStart(13)} ${(ms / 1000).toFixed(2).padStart(6)}s  ${status}`,
    );
  }
}

console.log(
  `\ntotal ${fmt(totalNodes)} leaf nodes in ${(totalMs / 1000).toFixed(1)}s = ${(totalNodes / totalMs / 1000).toFixed(1)} M leaves/s (bulk-counted)`,
);

// Three ways to quote speed on the same tree (depth 4 below). "Bulk leaves/s" is the headline
// number engines publish, but it never plays the last ply. "Leaf makes/s" plays every move.
// "Expansions/s" counts nodes that were both reached by a make and had their moves generated.
for (const c of [STANDARD_PERFT[0], STANDARD_PERFT[1], STANDARD_PERFT[5], STANDARD_PERFT[6]]) {
  if (!c) continue;
  const parsed = parseFen(c.fen);
  if (!parsed.ok) continue;
  const depth = 4;
  perft(parsed.value, 3, false); // warm up
  let start = performance.now();
  const leaves = perft(parsed.value, depth);
  const bulkMs = performance.now() - start;
  start = performance.now();
  perft(parsed.value, depth, false);
  const makeMs = performance.now() - start;
  const expansions = c.nodes[depth - 2] as number; // nodes at depth 3 each did make + generate
  const rate = (n: number, ms: number): string => (n / ms / 1000).toFixed(2);
  console.log(
    `${c.name.padEnd(24)} d${depth}: bulk leaves ${rate(leaves, bulkMs)} M/s | leaf makes ${rate(leaves, makeMs)} M/s | expansions ${rate(expansions + (c.nodes[depth - 3] as number) + (c.nodes[depth - 4] as number) + 1, bulkMs)} M/s`,
  );
}
if (failures > 0) process.exitCode = 1;
