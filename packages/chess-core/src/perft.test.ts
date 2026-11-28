import { describe, expect, it } from "vitest";
import { parseFen } from "./fen.ts";
import { perft, perftDivide } from "./perft.ts";
import { CHESS960_PERFT, type PerftCase, STANDARD_PERFT } from "./perft-positions.ts";

// The fast perft suite: runs on every PR. Deeper counts (to depth 5 and 6) live in
// `pnpm --filter @kingside/chess-core perft:deep`.

function cases(list: readonly PerftCase[]): [string, PerftCase, number][] {
  return list.flatMap((c) =>
    c.nodes
      .slice(0, c.fastDepth)
      .map((_, i): [string, PerftCase, number] => [`${c.name} depth ${i + 1}`, c, i + 1]),
  );
}

function position(c: PerftCase) {
  const r = parseFen(c.fen);
  if (!r.ok) throw new Error(`${c.name}: ${r.error.message}`);
  return r.value;
}

describe("perft: standard positions (Chess Programming Wiki)", () => {
  it.each(cases(STANDARD_PERFT))("%s", (_name, c, depth) => {
    expect(perft(position(c), depth)).toBe(c.nodes[depth - 1]);
  });
});

describe("perft: Chess960 positions (Ethereal set, Chess Programming Wiki)", () => {
  it("has at least ten positions", () => {
    expect(CHESS960_PERFT.length).toBeGreaterThanOrEqual(10);
  });
  it.each(cases(CHESS960_PERFT))("%s", (_name, c, depth) => {
    expect(perft(position(c), depth)).toBe(c.nodes[depth - 1]);
  });
});

describe("perft helpers", () => {
  const kiwipete = position(STANDARD_PERFT[1] as PerftCase);

  it("counts depth 0 as one node and validates depth", () => {
    expect(perft(kiwipete, 0)).toBe(1);
    expect(() => perft(kiwipete, -1)).toThrow(RangeError);
    expect(() => perft(kiwipete, 1.5)).toThrow(RangeError);
    expect(() => perftDivide(kiwipete, 0)).toThrow(RangeError);
  });

  it("gives the same count with and without bulk counting", () => {
    expect(perft(kiwipete, 3, false)).toBe(perft(kiwipete, 3));
  });

  it("divide lists every root move and sums to the perft count", () => {
    const rows = perftDivide(kiwipete, 3);
    expect(rows).toHaveLength(48);
    expect(rows.reduce((sum, r) => sum + r.nodes, 0)).toBe(97862);
    expect(rows.find((r) => r.uci === "e1g1")?.nodes).toBeGreaterThan(0);
    expect(perftDivide(kiwipete, 1).every((r) => r.nodes === 1)).toBe(true);
  });

  it("writes castling as king-takes-rook in Chess960 mode", () => {
    const uci = perftDivide(kiwipete, 1, true).map((r) => r.uci);
    expect(uci).toContain("e1h1");
    expect(uci).not.toContain("e1g1");
  });
});
