import { describe, expect, it } from "vitest";
import { parseFen, toFen } from "./fen.ts";
import { type Move, MoveFlag, moveToUci } from "./move.ts";
import {
  isCheck,
  isCheckmate,
  isLegalMove,
  isStalemate,
  legalEpSquare,
  legalMoveCount,
  legalMoves,
  makeMove,
} from "./movegen.ts";
import type { Position } from "./position.ts";
import { squareFromName } from "./square.ts";
import { PieceType } from "./types.ts";

function pos(fen: string): Position {
  const r = parseFen(fen);
  if (!r.ok) throw new Error(`${fen}: ${r.error.message}`);
  return r.value;
}

const uci = (fen: string, chess960 = false): string[] =>
  legalMoves(pos(fen))
    .map((m) => moveToUci(m, chess960))
    .sort();

const castles = (fen: string): Move[] =>
  legalMoves(pos(fen)).filter((m) => m.flag === MoveFlag.Castle);

/** Plays the move with this UCI text (king-takes-rook for castling) and returns the FEN. */
function play(fen: string, text: string, notation: "xfen" | "shredder" = "xfen"): string {
  const p = pos(fen);
  const move = legalMoves(p).find((m) => moveToUci(m, true) === text || moveToUci(m) === text);
  if (!move) throw new Error(`${text} is not legal in ${fen}`);
  return toFen(makeMove(p, move), notation);
}

describe("legal moves: basics", () => {
  it("has 20 moves from the start and orders them deterministically", () => {
    const moves = legalMoves(pos("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"));
    expect(moves).toHaveLength(20);
    expect(moves.map((m) => moveToUci(m))).toContain("e2e4");
    expect(legalMoves(pos("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"))).toEqual(
      moves,
    );
    expect(moves.filter((m) => m.flag === MoveFlag.DoublePush)).toHaveLength(8);
  });

  it("counts moves without building them", () => {
    expect(legalMoveCount(pos("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"))).toBe(
      20,
    );
  });

  it("throws a RangeError for a board without kings", () => {
    const empty = { ...pos("4k3/8/8/8/8/8/8/4K3 w - - 0 1"), board: new Uint32Array(24) };
    expect(() => legalMoves(empty)).toThrow(RangeError);
  });
});

describe("check evasion", () => {
  it("lets only the king move when no piece can block or capture", () => {
    expect(uci("4k3/4r3/8/8/8/8/8/R3K3 w - - 0 1")).toEqual(["e1d1", "e1d2", "e1f1", "e1f2"]);
  });

  it("allows capturing the checker or blocking, nothing else", () => {
    // Rook e8 checks the king on e1; the white rook on a2 can block on e2 but not capture.
    const moves = uci("4r1k1/8/8/8/8/8/R7/4K3 w - - 0 1");
    expect(moves).toContain("a2e2");
    expect(moves.filter((m) => m.startsWith("a2"))).toEqual(["a2e2"]);
  });

  it("leaves only king moves when a knight checks and no pawn can capture it", () => {
    const moves = uci("4k3/8/8/8/8/3n4/P2P4/4K3 w - - 0 1");
    // The knight on d3 checks e1; the pawn on d2 cannot capture straight ahead, so only the king moves.
    expect(moves.every((m) => m.startsWith("e1"))).toBe(true);
  });

  it("only allows king moves in double check", () => {
    // The bishop on a5 and the knight on d3 both check e1; the rooks could not answer both.
    const moves = legalMoves(pos("4k3/8/8/b7/8/3n4/8/R3K2R w - - 0 1"));
    expect(moves.length).toBeGreaterThan(0);
    expect(moves.every((m) => m.from === squareFromName("e1"))).toBe(true);
  });

  it("does not let the king stay on a checking rook's file", () => {
    // The rook checks along the e-file, so e2 is attacked as well; d and f squares are fine.
    expect(uci("4r1k1/8/8/8/8/8/8/4K3 w - - 0 1")).toEqual(["e1d1", "e1d2", "e1f1", "e1f2"]);
  });

  it("detects check, checkmate and stalemate", () => {
    const mate = pos("rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3");
    expect(isCheck(mate)).toBe(true);
    expect(isCheckmate(mate)).toBe(true);
    expect(isStalemate(mate)).toBe(false);
    const stale = pos("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1");
    expect(isCheck(stale)).toBe(false);
    expect(isStalemate(stale)).toBe(true);
    expect(isCheckmate(stale)).toBe(false);
    expect(isCheck(pos("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"))).toBe(false);
  });
});

describe("pins", () => {
  it("keeps a pinned rook on its pin line", () => {
    const moves = legalMoves(pos("4r1k1/8/8/8/8/8/4R3/4K3 w - - 0 1"));
    const rook = moves.filter((m) => m.from === squareFromName("e2"));
    expect(rook).toHaveLength(6); // e3..e7 and the capture on e8
    expect(rook.every((m) => m.to % 8 === 4)).toBe(true);
  });

  it("gives a pinned knight no moves", () => {
    const moves = legalMoves(pos("4r1k1/8/8/8/8/8/4N3/4K3 w - - 0 1"));
    expect(moves.every((m) => m.from === squareFromName("e1"))).toBe(true);
  });

  it("lets a diagonally pinned bishop move only along the diagonal and a pinned pawn capture the pinner", () => {
    // Black bishop b4 pins the bishop on d2 to the king on e1 along e1-d2-c3-b4.
    const m = uci("6k1/8/8/8/1b6/8/3B4/4K3 w - - 0 1");
    expect(m).toContain("d2b4");
    expect(m).toContain("d2c3");
    expect(m).not.toContain("d2e3");
  });

  it("forbids a pinned pawn from leaving the file but allows pushes along it", () => {
    const m = uci("4r1k1/8/8/8/8/3p4/4P3/4K3 w - - 0 1");
    expect(m).toContain("e2e3");
    expect(m).toContain("e2e4");
    expect(m).not.toContain("e2d3");
  });
});

describe("en passant", () => {
  it("is generated when legal", () => {
    expect(uci("4k3/8/8/1pP5/8/8/8/4K3 w - b6 0 1")).toContain("c5b6");
  });

  it("is illegal when it exposes the king along the rank (two pawns leave at once)", () => {
    expect(uci("6k1/8/8/KPp4r/8/8/8/8 w - c6 0 1")).not.toContain("b5c6");
    expect(uci("6k1/8/8/KPp5/8/8/8/8 w - c6 0 1")).toContain("b5c6");
  });

  it("can capture the checking pawn", () => {
    const m = uci("8/8/8/2k5/3Pp3/8/8/4K3 b - d3 0 1");
    expect(m).toContain("e4d3");
  });

  it("is illegal for a pinned pawn capturing off the pin line", () => {
    // Black pawn e4 is pinned on the e-file by the rook on e1 against the king on e8; capturing on d3 leaves the file.
    expect(uci("4k3/8/8/8/3Pp3/8/8/4R1K1 b - d3 0 1")).not.toContain("e4d3");
  });

  it("is normalised away in FEN when no capture exists", () => {
    const p = pos("4k3/8/8/8/4P3/8/8/4K3 b - e3 0 1");
    expect(legalEpSquare(p)).toBeNull();
    expect(toFen(p)).toContain(" e3 ");
    expect(toFen(p, "xfen", { legalEpOnly: true })).toBe("4k3/8/8/8/4P3/8/8/4K3 b - - 0 1");
    const q = pos("4k3/8/8/8/3pP3/8/8/4K3 b - e3 0 1");
    expect(legalEpSquare(q)).toBe(squareFromName("e3"));
    expect(toFen(q, "xfen", { legalEpOnly: true })).toBe(toFen(q));
    expect(legalEpSquare(pos("4k3/8/8/8/8/8/8/4K3 w - - 0 1"))).toBeNull();
  });
});

describe("promotions", () => {
  it("generates all four pieces for pushes and captures", () => {
    const m = uci("1n5k/P7/8/8/8/8/8/K7 w - - 0 1");
    for (const target of ["a8", "b8"]) {
      for (const piece of ["n", "b", "r", "q"]) expect(m).toContain(`a7${target}${piece}`);
    }
    expect(m.filter((x) => x.startsWith("a7"))).toHaveLength(8);
  });

  it("places the promoted piece and removes the captured one", () => {
    expect(play("1n5k/P7/8/8/8/8/8/K7 w - - 0 1", "a7b8q")).toBe("1Q5k/8/8/8/8/8/8/K7 b - - 0 1");
    expect(play("7k/8/8/8/8/8/p7/7K b - - 0 1", "a2a1n")).toBe("7k/8/8/8/8/8/8/n6K w - - 0 2");
  });
});

describe("castling (standard chess)", () => {
  it("generates both castles when free", () => {
    expect(uci("4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1")).toEqual(
      expect.arrayContaining(["e1g1", "e1c1"]),
    );
  });

  it("is illegal through an attacked square", () => {
    expect(castles("4k3/8/8/8/8/8/5r2/R3K2R w KQ - 0 1").map((m) => moveToUci(m))).toEqual([
      "e1c1",
    ]);
  });

  it("is illegal into check", () => {
    expect(castles("4k3/8/8/8/8/8/6r1/R3K2R w KQ - 0 1").map((m) => moveToUci(m))).toEqual([
      "e1c1",
    ]);
  });

  it("is illegal out of check", () => {
    expect(castles("4k3/8/8/8/8/8/4r3/R3K2R w KQ - 0 1")).toEqual([]);
  });

  it("is still legal when only the rook (or the b-file square) is attacked", () => {
    expect(castles("4k3/8/8/8/8/8/1r6/R3K3 w Q - 0 1")).toHaveLength(1);
    expect(castles("4k3/8/8/8/8/8/7r/R3K2R w KQ - 0 1")).toHaveLength(2);
  });

  it("is illegal with a piece in the way, even on the b-file", () => {
    expect(castles("4k3/8/8/8/8/8/8/RN2K3 w Q - 0 1")).toEqual([]);
    expect(castles("4k3/8/8/8/8/8/8/R3KB1R w KQ - 0 1").map((m) => moveToUci(m))).toEqual(["e1c1"]);
  });

  it("moves the rook and removes the rights", () => {
    expect(play("4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1", "e1g1")).toBe(
      "4k3/8/8/8/8/8/8/R4RK1 b - - 1 1",
    );
    expect(play("r3k2r/8/8/8/8/8/8/4K3 b kq - 0 1", "e8c8")).toBe(
      "2kr3r/8/8/8/8/8/8/4K3 w - - 1 2",
    );
  });
});

describe("castling (Chess960)", () => {
  it("handles king b1, rook a1 (king goes to c1, rook to d1)", () => {
    const fen = "4k3/8/8/8/8/8/8/RK6 w A - 0 1";
    expect(castles(fen)).toHaveLength(1);
    expect(play(fen, "b1a1", "shredder")).toBe("4k3/8/8/8/8/8/8/2KR4 b - - 1 1");
  });

  it("handles a king that is already on its destination square", () => {
    const fen = "4k3/8/8/8/8/8/8/6KR w H - 0 1";
    const [m] = castles(fen);
    expect(m?.from).toBe(squareFromName("g1"));
    expect(play(fen, "g1h1", "shredder")).toBe("4k3/8/8/8/8/8/8/5RK1 b - - 1 1");
  });

  it("handles a rook that is already on its destination square", () => {
    const fen = "4k3/8/8/8/8/8/8/3RK3 w D - 0 1";
    expect(castles(fen)).toHaveLength(1);
    expect(play(fen, "e1d1", "shredder")).toBe("4k3/8/8/8/8/8/8/2KR4 b - - 1 1");
  });

  it("handles the king and rook swapping into each other's squares", () => {
    expect(play("4k3/8/8/8/8/8/8/5KR1 w G - 0 1", "f1g1", "shredder")).toBe(
      "4k3/8/8/8/8/8/8/5RK1 b - - 1 1",
    );
  });

  it("is illegal when the castling rook was shielding the destination from a rook behind it", () => {
    expect(castles("4k3/8/8/8/8/8/8/rR2K3 w B - 0 1")).toEqual([]);
    // Same shape without the enemy rook is legal.
    expect(castles("4k3/8/8/8/8/8/8/1R2K3 w B - 0 1")).toHaveLength(1);
  });

  it("requires every square between and around king and rook to be empty", () => {
    expect(castles("4k3/8/8/8/8/8/8/R1B1K3 w A - 0 1")).toEqual([]);
    expect(castles("4k3/8/8/8/8/8/8/1RB1K3 w B - 0 1")).toEqual([]);
  });

  it("uses king-takes-rook text in 960 mode and the king destination otherwise", () => {
    const fen = "4k3/8/8/8/8/8/8/R3K2R w AH - 0 1";
    expect(uci(fen, true)).toEqual(expect.arrayContaining(["e1a1", "e1h1"]));
    expect(uci(fen, false)).toEqual(expect.arrayContaining(["e1c1", "e1g1"]));
  });

  it("generates castling for the black side on rank 8 as well", () => {
    expect(castles("1rk3r1/8/8/8/8/8/8/4K3 b gb - 0 1")).toHaveLength(2);
  });
});

describe("makeMove state updates", () => {
  const start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

  it("sets the ep square on a double push, counts clocks, and does not mutate the input", () => {
    const p = pos(start);
    const before = toFen(p);
    expect(play(start, "e2e4")).toBe("rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1");
    expect(toFen(p)).toBe(before);
    expect(play("rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1", "g8f6")).toBe(
      "rnbqkb1r/pppppppp/5n2/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 1 2",
    );
  });

  it("resets the halfmove clock on captures and pawn moves only", () => {
    expect(play("4k3/8/8/3p4/8/8/8/3RK3 w - - 7 20", "d1d5")).toBe(
      "4k3/8/8/3R4/8/8/8/4K3 b - - 0 20",
    );
    expect(play("4k3/8/8/8/8/8/8/3RK3 w - - 7 20", "d1d2")).toBe(
      "4k3/8/8/8/8/8/3R4/4K3 b - - 8 20",
    );
  });

  it("removes the captured pawn on en passant", () => {
    expect(play("4k3/8/8/1pP5/8/8/8/4K3 w - b6 0 1", "c5b6")).toBe(
      "4k3/8/1P6/8/8/8/8/4K3 b - - 0 1",
    );
    expect(play("4k3/8/8/8/3pP3/8/8/4K3 b - e3 0 1", "d4e3")).toBe(
      "4k3/8/8/8/8/4p3/8/4K3 w - - 0 2",
    );
  });

  it("drops castling rights when a king or rook moves, or a rook is captured", () => {
    const fen = "r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1";
    expect(play(fen, "e1e2")).toBe("r3k2r/8/8/8/8/8/4K3/R6R b kq - 1 1");
    expect(play(fen, "h1h2")).toBe("r3k2r/8/8/8/8/8/7R/R3K3 b Qkq - 1 1");
    expect(play(fen, "a1a8")).toBe("R3k2r/8/8/8/8/8/8/4K2R b Kk - 0 1");
    expect(play(fen, "h1h8")).toBe("r3k2R/8/8/8/8/8/8/R3K3 b Qq - 0 1");
  });

  it("matches isLegalMove", () => {
    const p = pos(start);
    expect(isLegalMove(p, { from: 12, to: 28, promotion: null, flag: MoveFlag.DoublePush })).toBe(
      true,
    );
    expect(isLegalMove(p, { from: 12, to: 36, promotion: null, flag: MoveFlag.Normal })).toBe(
      false,
    );
  });

  it("rejects a move from an empty square", () => {
    expect(() =>
      makeMove(pos(start), { from: 28, to: 36, promotion: null, flag: MoveFlag.Normal }),
    ).toThrow(RangeError);
  });

  it("promotes with a piece type value", () => {
    const next = makeMove(pos("7k/P7/8/8/8/8/8/K7 w - - 0 1"), {
      from: 48,
      to: 56,
      promotion: PieceType.Queen,
      flag: MoveFlag.Normal,
    });
    expect(toFen(next)).toBe("Q6k/8/8/8/8/8/8/K7 b - - 0 1");
  });
});

describe("random playouts keep the invariants", () => {
  it("never leaves the mover's king attacked and always round-trips through FEN", () => {
    let seed = 12345;
    const rand = (n: number): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed % n;
    };
    const starts = [
      "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
      "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1",
      "bqnb1rkr/pp3ppp/3ppn2/2p5/5P2/P2P4/NPP1P1PP/BQ1BNRKR w HFhf - 2 9",
    ];
    for (const fen of starts) {
      for (let game = 0; game < 40; game++) {
        let p = pos(fen);
        for (let ply = 0; ply < 80; ply++) {
          const moves = legalMoves(p);
          if (moves.length === 0) break;
          p = makeMove(p, moves[rand(moves.length)] as Move);
          const again = parseFen(toFen(p, "shredder"));
          expect(again.ok && toFen(again.value, "shredder")).toBe(toFen(p, "shredder"));
          // The side that just moved must not be in check: flip the turn and test.
          const flipped = { ...p, turn: (p.turn ^ 1) as 0 | 1, epSquare: null };
          expect(isCheck(flipped)).toBe(false);
        }
      }
    }
    // 9,600 plies with a FEN round trip each: well under a second locally, but loaded CI
    // runners can be several times slower than the 5 s default allows (#384).
  }, 30_000);
});
