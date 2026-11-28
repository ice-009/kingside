import { describe, it } from "vitest";
import { createBoard, pieceAt, putPiece } from "./board.ts";
import { chess960Position } from "./chess960.ts";
import { parseFen, toFen } from "./fen.ts";
import { NO_CASTLING, type Position, positionsEqual } from "./position.ts";
import { Color, type Piece, PieceType } from "./types.ts";

// Small deterministic PRNG (mulberry32) so failures are reproducible.
function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A structurally valid random position: a 960 start with pawns scattered and pieces dropped. */
function randomPosition(rand: () => number): Position {
  const base = chess960Position(Math.floor(rand() * 960)) as Position;
  const pick = (n: number) => Math.floor(rand() * n);
  const keepBackRanks = rand() < 0.5; // keeps castling valid; otherwise strip rights and pieces
  const taken = new Set<number>();
  const placed: [number, Piece][] = [];
  for (let s = 0; s < 64; s++) if (pieceAt(base.board, s) !== null) taken.add(s);
  for (let s = 0; s < 64; s++) {
    const p = pieceAt(base.board, s);
    if (p === null) continue;
    let dest = s;
    if (p.type === PieceType.Pawn && rand() < 0.3) {
      const candidate = 8 * (1 + pick(6)) + pick(8);
      if (!taken.has(candidate)) {
        taken.delete(s);
        taken.add(candidate);
        dest = candidate;
      }
    }
    const drop =
      !keepBackRanks && p.type !== PieceType.King && p.type !== PieceType.Pawn && rand() < 0.5;
    if (!drop) placed.push([dest, p]);
  }
  const board = createBoard();
  for (const [sq, p] of placed) putPiece(board, sq, p);
  return {
    board,
    turn: rand() < 0.5 ? Color.White : Color.Black,
    castling: keepBackRanks ? base.castling : NO_CASTLING,
    epSquare: null,
    halfmoveClock: pick(100),
    fullmoveNumber: 1 + pick(300),
  };
}

describe("round-trip property", () => {
  it("parseFen(toFen(p)) equals p for 100k random positions, in both notations", () => {
    const rand = rng(0xc0ffee);
    for (let i = 0; i < 100_000; i++) {
      const p = randomPosition(rand);
      const notation = i % 2 === 0 ? "xfen" : "shredder";
      const fen = toFen(p, notation);
      const back = parseFen(fen);
      if (!back.ok || !positionsEqual(p, back.value)) {
        throw new Error(
          `round trip failed (#${i}, ${notation}): ${fen} -> ${JSON.stringify(back)}`,
        );
      }
    }
  }, 60_000);
});
