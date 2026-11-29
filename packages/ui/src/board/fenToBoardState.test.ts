import { describe, expect, it } from "vitest";
import { fenToBoardState, sanForMove } from "./fenToBoardState.ts";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

describe("fenToBoardState", () => {
  it("reads placement and turn from a legal FEN", () => {
    expect(fenToBoardState(START)).toEqual({
      placement: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR",
      turn: "white",
      check: undefined,
      valid: true,
    });
  });

  it("finds the checked king of the side to move, for either colour", () => {
    // 1.e4 f5 2.Qh5+ : black king on e8 is in check
    const black = fenToBoardState("rnbqkbnr/ppppp1pp/8/5p1Q/4P3/8/PPPP1PPP/RNB1KBNR b KQkq - 1 2");
    expect(black.turn).toBe("black");
    expect(black.check).toBe("e8");
    // white king on e1 checked by a rook on e8
    expect(fenToBoardState("4r1k1/8/8/8/8/8/8/4K3 w - - 0 1").check).toBe("e1");
  });

  it("accepts a Chess960 start position", () => {
    const state = fenToBoardState(
      "bqnb1rkr/pp3ppp/3ppn2/2p5/5P2/P2P4/NPP1P1PP/BQ1BNRKR w HFhf - 2 9",
    );
    expect(state.valid).toBe(true);
    expect(state.turn).toBe("white");
  });

  it("degrades for a FEN chess-core rejects: still draws, but knows nothing about the rules", () => {
    const state = fenToBoardState("8/8/8/4k3/8/8/4K3/8 b");
    expect(state).toEqual({
      placement: "8/8/8/4k3/8/8/4K3/8",
      turn: "black",
      check: undefined,
      valid: false,
    });
    expect(fenToBoardState("").turn).toBeUndefined();
  });
});

describe("sanForMove", () => {
  it("formats a move the board reported", () => {
    expect(sanForMove(START, "g1", "f3")).toBe("Nf3");
    expect(sanForMove(START, "e2", "e4")).toBe("e4");
  });

  it("handles promotion, and returns an empty string for an unfinished one", () => {
    const fen = "8/P6k/8/8/8/8/8/K7 w - - 0 1";
    expect(sanForMove(fen, "a7", "a8", "q")).toBe("a8=Q");
    expect(sanForMove(fen, "a7", "a8")).toBe("");
  });

  it("reads castling both as king-two-squares and as king-takes-rook", () => {
    const fen = "r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1";
    expect(sanForMove(fen, "e1", "g1")).toBe("O-O");
    expect(sanForMove(fen, "e1", "a1")).toBe("O-O-O");
  });

  it("returns an empty string for an illegal move or an unparseable FEN", () => {
    expect(sanForMove(START, "e2", "e5")).toBe("");
    expect(sanForMove("nonsense", "e2", "e4")).toBe("");
  });
});
