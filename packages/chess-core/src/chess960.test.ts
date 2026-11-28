import { describe, expect, it } from "vitest";
import { chess960Position } from "./chess960.ts";
import { toFen } from "./fen.ts";

function backRank(index: number): string {
  const p = chess960Position(index);
  if (p === null) throw new Error("out of range");
  return toFen(p).split(" ")[0]?.split("/")[7]?.toUpperCase() ?? "";
}

describe("chess960Position", () => {
  it.each([
    [0, "BBQNNRKR"],
    [518, "RNBQKBNR"],
    [959, "RKRNNQBB"],
    [1, "BQNBNRKR"],
    [2, "BQNNRBKR"],
    [3, "BQNNRKRB"],
  ])("#%i is %s", (index, rank) => {
    expect(backRank(index)).toBe(rank);
  });

  it("generates 960 distinct, legal-shaped starts", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 960; i++) {
      const rank = backRank(i);
      seen.add(rank);
      // king between rooks, bishops on opposite colours
      const k = rank.indexOf("K");
      expect(rank.indexOf("R")).toBeLessThan(k);
      expect(rank.lastIndexOf("R")).toBeGreaterThan(k);
      expect((rank.indexOf("B") + rank.lastIndexOf("B")) % 2).toBe(1);
    }
    expect(seen.size).toBe(960);
  });

  it("rejects out-of-range or non-integer indices", () => {
    expect(chess960Position(-1)).toBeNull();
    expect(chess960Position(960)).toBeNull();
    expect(chess960Position(1.5)).toBeNull();
  });
});
