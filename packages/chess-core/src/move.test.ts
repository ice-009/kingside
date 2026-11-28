import { describe, expect, it } from "vitest";
import { castleSquares, MoveFlag, movesEqual, moveToUci, packMove, unpackMove } from "./move.ts";
import { squareFromName } from "./square.ts";
import { PieceType } from "./types.ts";

const sq = (name: string): number => squareFromName(name) as number;

describe("move packing", () => {
  it("round-trips every field", () => {
    const packed = packMove(sq("a7"), sq("b8"), PieceType.Queen, MoveFlag.Normal, PieceType.Pawn);
    expect(unpackMove(packed)).toEqual({
      from: sq("a7"),
      to: sq("b8"),
      promotion: PieceType.Queen,
      flag: MoveFlag.Normal,
    });
    expect(unpackMove(packMove(63, 0, 0, MoveFlag.Castle, PieceType.King))).toEqual({
      from: 63,
      to: 0,
      promotion: null,
      flag: MoveFlag.Castle,
    });
  });

  it("compares moves by value", () => {
    const a = { from: 1, to: 2, promotion: null, flag: MoveFlag.Normal } as const;
    expect(movesEqual(a, { ...a })).toBe(true);
    expect(movesEqual(a, { ...a, promotion: PieceType.Rook })).toBe(false);
    expect(movesEqual(a, { ...a, flag: MoveFlag.DoublePush })).toBe(false);
  });
});

describe("castling squares and UCI", () => {
  it("puts king and rook on g/f (king side) or c/d (queen side) of the king's rank", () => {
    expect(castleSquares(sq("e1"), sq("h1"))).toEqual({ king: sq("g1"), rook: sq("f1") });
    expect(castleSquares(sq("b8"), sq("a8"))).toEqual({ king: sq("c8"), rook: sq("d8") });
    expect(castleSquares(sq("g1"), sq("h1"))).toEqual({ king: sq("g1"), rook: sq("f1") });
  });

  it("writes promotions and both castling styles", () => {
    const promo = {
      from: sq("a7"),
      to: sq("a8"),
      promotion: PieceType.Knight,
      flag: MoveFlag.Normal,
    };
    expect(moveToUci(promo)).toBe("a7a8n");
    const castle = { from: sq("e1"), to: sq("h1"), promotion: null, flag: MoveFlag.Castle };
    expect(moveToUci(castle)).toBe("e1g1");
    expect(moveToUci(castle, true)).toBe("e1h1");
  });
});
