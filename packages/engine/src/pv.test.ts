import { parseFen, startingPosition, toFen } from "@kingside/chess-core";
import { describe, expect, it } from "vitest";
import { pvToMoves } from "./pv.ts";

describe("pvToMoves", () => {
  it("replays a legal line and returns each position", () => {
    const result = pvToMoves(startingPosition(), ["e2e4", "e7e5", "g1f3"]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.moves).toHaveLength(3);
    expect(toFen(result.positions[1] as never)).toBe(
      "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq e6 0 2",
    );
  });

  it("reports the first illegal move and keeps the valid prefix", () => {
    const result = pvToMoves(startingPosition(), ["e2e4", "e2e4", "g1f3"]);
    expect(result).toMatchObject({ ok: false, error: { index: 1, move: "e2e4" } });
    expect(result.moves).toHaveLength(1);
  });

  it("accepts an empty pv and understands castling and promotion", () => {
    expect(pvToMoves(startingPosition(), [])).toMatchObject({ ok: true, moves: [] });
    const castle = parseFen("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1");
    const promo = parseFen("4k3/P7/8/8/8/8/8/4K3 w - - 0 1");
    if (!castle.ok || !promo.ok) throw new Error("fixture");
    expect(pvToMoves(castle.value, ["e1g1", "e8c8"]).ok).toBe(true);
    expect(pvToMoves(promo.value, ["a7a8q", "e8d7"]).ok).toBe(true);
    expect(pvToMoves(promo.value, ["a7a8"]).ok).toBe(false);
  });
});
