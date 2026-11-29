import { describe, expect, it } from "vitest";
import { parseFen } from "./fen.ts";
import {
  countRepetitions,
  type GameState,
  gameFromPosition,
  playMove,
  repetitionCount,
  repetitionKey,
  startGame,
} from "./game.ts";
import { legalMoves } from "./movegen.ts";
import { CHESS960_PERFT, STANDARD_PERFT } from "./perft-positions.ts";
import { gameStatus } from "./rules.ts";
import { squareFromName } from "./square.ts";
import { hashEquals, hashPosition } from "./zobrist.ts";

function fromFen(fen: string): GameState {
  const r = parseFen(fen);
  if (!r.ok) throw new Error(`${fen}: ${r.error.message}`);
  return gameFromPosition(r.value);
}

/** Plays UCI-style from-to pairs ("g1f3"); promotions and castling are not needed here. */
function play(state: GameState, ...uci: string[]): GameState {
  let s = state;
  for (const text of uci) {
    const from = squareFromName(text.slice(0, 2));
    const to = squareFromName(text.slice(2, 4));
    const move = legalMoves(s.position).find((m) => m.from === from && m.to === to);
    if (!move) throw new Error(`illegal ${text}`);
    s = playMove(s, move);
  }
  return s;
}

/** Small deterministic PRNG so failures reproduce. */
function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("incremental hash", () => {
  it("equals hashPosition on every position of >= 100k random-game plies", () => {
    const starts = [...STANDARD_PERFT, ...CHESS960_PERFT].map((c) => c.fen);
    const rand = mulberry32(370);
    let positions = 0;
    for (let g = 0; g < 2000; g++) {
      let s = fromFen(starts[g % starts.length] as string);
      for (let ply = 0; ply < 120; ply++) {
        const moves = legalMoves(s.position);
        if (moves.length === 0) break;
        s = playMove(s, moves[Math.floor(rand() * moves.length)] as (typeof moves)[number]);
        positions++;
        const full = hashPosition(s.position);
        if (!hashEquals(s.hash, full)) {
          throw new Error(`hash mismatch in game ${g} ply ${ply}`);
        }
      }
    }
    expect(positions).toBeGreaterThanOrEqual(100_000);
  }, 60_000);

  it("agrees at every node of kiwipete to depth 3 (castling, en passant, promotions)", () => {
    const kiwipete = STANDARD_PERFT[1];
    if (!kiwipete) throw new Error("missing kiwipete");
    let nodes = 0;
    const walk = (s: GameState, depth: number): void => {
      if (depth === 0) return;
      for (const m of legalMoves(s.position)) {
        const child = playMove(s, m);
        nodes++;
        expect(hashEquals(child.hash, hashPosition(child.position))).toBe(true);
        walk(child, depth - 1);
      }
    };
    walk(fromFen(kiwipete.fen), 3);
    expect(nodes).toBe(99_949); // 48 + 2,039 + 97,862 nodes at depths 1 to 3
  }, 60_000);
});

describe("history window", () => {
  it("is emptied by a pawn move or capture and never exceeds the halfmove clock", () => {
    let s = startGame();
    s = play(s, "g1f3", "g8f6", "f3g1", "f6g8");
    expect(s.history).toHaveLength(4);
    s = play(s, "e2e4");
    expect(s.history).toHaveLength(0);
    s = play(s, "e7e5", "g1f3");
    expect(s.history.length).toBeLessThanOrEqual(s.position.halfmoveClock);
  });
});

describe("repetition", () => {
  const shuffle = ["g1f3", "g8f6", "f3g1", "f6g8"];

  it("counts repeated positions in the start position knight shuffle", () => {
    let s = startGame();
    expect(repetitionCount(s)).toBe(1);
    s = play(s, ...shuffle);
    expect(repetitionCount(s)).toBe(2);
    expect(gameStatus(s.position, s.history)).toBe("ongoing");
    s = play(s, ...shuffle);
    expect(repetitionCount(s)).toBe(3);
    expect(gameStatus(s.position, s.history)).toBe("threefold_repetition");
  });

  it("reports fivefold repetition as an automatic draw", () => {
    let s = startGame();
    for (let i = 0; i < 4; i++) s = play(s, ...shuffle);
    expect(repetitionCount(s)).toBe(5);
    expect(gameStatus(s.position, s.history)).toBe("fivefold_repetition");
  });

  it("does not see repetitions without history", () => {
    let s = startGame();
    for (let i = 0; i < 2; i++) s = play(s, ...shuffle);
    expect(gameStatus(s.position)).toBe("ongoing");
  });

  it("does not count a position that differs only in castling rights", () => {
    // Same board after each 4-ply cycle, but the first cycle loses White's kingside right.
    let s = fromFen("r3k3/8/8/8/8/8/8/4K2R w K - 0 1");
    const cycle = ["h1g1", "a8b8", "g1h1", "b8a8"];
    const first = s;
    s = play(s, ...cycle);
    expect(s.position.board).toEqual(first.position.board);
    expect(hashEquals(s.hash, first.hash)).toBe(false);
    expect(repetitionCount(s)).toBe(1); // first time with the right gone
    s = play(s, ...cycle);
    expect(repetitionCount(s)).toBe(2);
    s = play(s, ...cycle);
    expect(repetitionCount(s)).toBe(3);
    expect(gameStatus(s.position, s.history)).toBe("threefold_repetition");
  });

  it("treats a pinned (illegal) en-passant capture as no en-passant right (FIDE 9.2)", () => {
    // White king a5 and pawn b5 are pinned along the fifth rank by the rook on h5 once Black's
    // pawn lands on c5. Polyglot still hashes the c-file (a pawn is beside it); FIDE does not.
    let s = fromFen("4k1n1/2p5/8/KP5r/8/8/8/6N1 b - - 0 1");
    s = play(s, "c7c5");
    const withEp = s;
    expect(withEp.position.epSquare).toBe(squareFromName("c6"));
    expect(legalMoves(withEp.position).some((m) => m.flag === 2)).toBe(false);
    s = play(s, "g1f3", "g8f6", "f3g1", "f6g8");
    expect(hashEquals(s.hash, withEp.hash)).toBe(false); // raw Polyglot hashes differ
    expect(hashEquals(repetitionKey(withEp.position, withEp.hash), s.hash)).toBe(true);
    expect(repetitionCount(s)).toBe(2);
    s = play(s, "g1f3", "g8f6", "f3g1", "f6g8");
    expect(repetitionCount(s)).toBe(3);
    expect(gameStatus(s.position, s.history)).toBe("threefold_repetition");
  });

  it("countRepetitions only looks back as far as the halfmove clock", () => {
    const s = play(startGame(), "g1f3", "g8f6", "f3g1", "f6g8");
    const key = repetitionKey(s.position, s.hash);
    expect(countRepetitions(s.position, key, s.history)).toBe(2);
    expect(countRepetitions({ ...s.position, halfmoveClock: 0 }, key, s.history)).toBe(1);
  });
});

describe("move-count draws", () => {
  const s75 = "4k3/8/8/8/8/8/8/3RK3 w - - 150 80";
  it("reports the 75-move rule as automatic and the 50-move rule as claimable", () => {
    expect(gameStatus(fromFen(s75).position)).toBe("seventy_five_move");
    expect(gameStatus(fromFen("4k3/8/8/8/8/8/8/3RK3 w - - 100 80").position)).toBe("fifty_move");
  });
});
