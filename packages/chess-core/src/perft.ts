import { type Move, moveToUci, unpackMove } from "./move.ts";
import { generate, makeInto, SearchStack } from "./movegen.ts";
import type { Position } from "./position.ts";

// Perft ("performance test") counts the leaf nodes of the legal-move tree to a fixed depth. The
// numbers are published for many positions, so any generation bug (a missed castle, an illegal
// en passant, a wrong promotion) changes the count: it is the correctness oracle for movegen.

function walk(s: SearchStack, ply: number, depth: number, bulk: boolean): number {
  if (depth === 0) return 1;
  const n = generate(s, ply);
  if (depth === 1 && bulk) return n; // bulk counting: the leaves are just the legal moves
  const base = ply * 256;
  let total = 0;
  for (let i = 0; i < n; i++) {
    makeInto(s, ply, s.moves[base + i] as number);
    total += walk(s, ply + 1, depth - 1, bulk);
  }
  return total;
}

/**
 * Number of leaf nodes of the legal-move tree `depth` plies deep (`perft(p, 0) === 1`). With
 * `bulk` (default) the last ply is counted without playing the moves, which is what makes perft
 * fast; pass `false` to play every leaf move too, the honest cost of a full make + generate per
 * node (used for the nodes-per-second numbers).
 */
export function perft(position: Position, depth: number, bulk = true): number {
  if (!Number.isInteger(depth) || depth < 0) throw new RangeError("depth must be an integer >= 0");
  if (depth === 0) return 1;
  const s = new SearchStack(depth + 1);
  s.load(0, position);
  return walk(s, 0, depth, bulk);
}

export interface DivideEntry {
  readonly move: Move;
  /** UCI text of the move (king-takes-rook for castling when `chess960`). */
  readonly uci: string;
  readonly nodes: number;
}

/**
 * Perft per root move. Compare with another engine's `go perft N` output line by line to find
 * which subtree disagrees, then repeat on that child at depth - 1 until the faulty move is found.
 */
export function perftDivide(position: Position, depth: number, chess960 = false): DivideEntry[] {
  if (!Number.isInteger(depth) || depth < 1) throw new RangeError("depth must be an integer >= 1");
  const s = new SearchStack(depth + 1);
  s.load(0, position);
  const n = generate(s, 0);
  const out: DivideEntry[] = [];
  for (let i = 0; i < n; i++) {
    const packed = s.moves[i] as number;
    const move = unpackMove(packed);
    let nodes = 1;
    if (depth > 1) {
      makeInto(s, 0, packed);
      nodes = walk(s, 1, depth - 1, true);
    }
    out.push({ move, uci: moveToUci(move, chess960), nodes });
  }
  return out;
}
