import { describe, expect, it } from "vitest";
import { parseFen } from "./fen.ts";
import { gameStatus, hasInsufficientMaterial, isValid, positionIssues } from "./rules.ts";

function pos(fen: string) {
  const r = parseFen(fen);
  if (!r.ok) throw new Error(`${fen}: ${r.error.message}`);
  return r.value;
}

describe("positionIssues / isValid", () => {
  it("accepts ordinary positions", () => {
    expect(isValid(pos("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"))).toBe(true);
    expect(positionIssues(pos("4k3/8/8/8/8/8/8/4K3 w - - 0 1"))).toEqual([]);
  });

  it("rejects adjacent kings", () => {
    expect(positionIssues(pos("8/8/8/3kK3/8/8/8/8 w - - 0 1"))).toContain("kings_adjacent");
    expect(positionIssues(pos("8/8/8/4k3/4K3/8/8/8 w - - 0 1"))).toContain("kings_adjacent");
  });

  it("rejects a position where the side not to move is in check", () => {
    expect(positionIssues(pos("4k3/8/8/8/8/8/4R3/4K3 w - - 0 1"))).toEqual(["opponent_in_check"]);
    expect(positionIssues(pos("4k3/8/8/8/8/8/4R3/4K3 b - - 0 1"))).toEqual([]);
  });

  it("rejects three checkers on the side to move", () => {
    // Rook e8, bishop b4 and knight d3 all attack the king on e1.
    expect(positionIssues(pos("4r1k1/8/8/8/1b6/3n4/8/4K3 w - - 0 1"))).toContain(
      "too_many_checkers",
    );
    expect(positionIssues(pos("4r1k1/8/8/8/8/8/8/4K3 w - - 0 1"))).not.toContain(
      "too_many_checkers",
    );
  });

  it("rejects more promoted pieces than missing pawns allow", () => {
    expect(positionIssues(pos("4k3/8/8/8/8/8/PPPPPPPP/QQ2K3 w - - 0 1"))).toEqual([
      "too_many_promoted_pieces",
    ]);
    expect(isValid(pos("4k3/8/8/8/8/8/PPPPPPP1/QQ2K3 w - - 0 1"))).toBe(true);
    expect(isValid(pos("4k3/8/8/8/8/8/PPPPPPPP/NNN1K3 w - - 0 1"))).toBe(false);
    expect(isValid(pos("4k3/8/8/8/8/8/PPPPPPPP/BBB1K3 w - - 0 1"))).toBe(false);
    expect(isValid(pos("4k3/8/8/8/8/8/PPPPPPPP/RRR1K3 w - - 0 1"))).toBe(false);
  });
});

describe("insufficient material", () => {
  it.each([
    ["4k3/8/8/8/8/8/8/4K3 w - - 0 1", true],
    ["4k3/8/8/8/8/8/8/3NK3 w - - 0 1", true],
    ["4k3/8/8/8/8/8/8/3BK3 w - - 0 1", true],
    ["4k3/8/8/8/8/8/8/2B1K1b1 w - - 0 1", true], // c1 and g1 are both dark squares
    ["4k3/8/8/8/8/8/8/2B1K2b w - - 0 1", false], // c1 dark, h1 light: opposite colours can mate
    ["4k3/8/8/8/8/8/8/2NBK3 w - - 0 1", false],
    ["4k3/8/8/8/8/8/8/2NNK3 w - - 0 1", false],
    ["4k3/8/8/8/8/8/P7/4K3 w - - 0 1", false],
    ["4k3/8/8/8/8/8/8/3RK3 w - - 0 1", false],
    ["4k3/8/8/8/8/8/8/3QK3 w - - 0 1", false],
    ["4k3/8/8/8/8/8/8/3BK2B w - - 0 1", true], // d1 and h1 are both light squares
  ])("%s -> %s", (fen, expected) => {
    expect(hasInsufficientMaterial(pos(fen))).toBe(expected);
  });
});

describe("gameStatus", () => {
  it("reports each terminal state and ongoing play", () => {
    expect(gameStatus(pos("rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3"))).toBe(
      "checkmate",
    );
    expect(gameStatus(pos("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1"))).toBe("stalemate");
    expect(gameStatus(pos("4k3/8/8/8/8/8/8/4K3 w - - 0 1"))).toBe("insufficient_material");
    expect(gameStatus(pos("4k3/8/8/8/8/8/8/3RK3 w - - 100 80"))).toBe("fifty_move");
    expect(gameStatus(pos("4k3/8/8/8/8/8/8/3RK3 w - - 99 80"))).toBe("ongoing");
  });

  it("prefers checkmate over the fifty-move rule", () => {
    expect(gameStatus(pos("rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 100 3"))).toBe(
      "checkmate",
    );
  });
});
