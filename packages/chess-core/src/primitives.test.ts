import { describe, expect, it } from "vitest";
import { bit, forEachSquare, isHigh, lsb32, popcount32 } from "./bitboard.ts";
import {
  boardsEqual,
  cloneBoard,
  colorOccupancy,
  createBoard,
  pieceAt,
  pieceBitboard,
  putPiece,
} from "./board.ts";
import { startingPosition } from "./position.ts";
import { err, ok } from "./result.ts";
import { fileOf, isSquare, rankOf, squareFromName, squareName, squareOf } from "./square.ts";
import { Color, PieceType } from "./types.ts";

describe("square", () => {
  it("maps names both ways for all 64 squares", () => {
    for (let s = 0; s < 64; s++) expect(squareFromName(squareName(s))).toBe(s);
    expect(squareName(0)).toBe("a1");
    expect(squareName(28)).toBe("e4");
    expect(squareName(63)).toBe("h8");
    expect(squareOf(fileOf(28), rankOf(28))).toBe(28);
  });
  it("rejects bad names and numbers", () => {
    for (const n of ["", "e", "e44", "i1", "a0", "a9", "E4"]) expect(squareFromName(n)).toBeNull();
    expect(isSquare(63)).toBe(true);
    expect(isSquare(64)).toBe(false);
    expect(isSquare(-1)).toBe(false);
    expect(isSquare(1.5)).toBe(false);
  });
});

describe("bitboard halves", () => {
  it("popcount and lsb agree with a naive loop", () => {
    for (const x of [0, 1, 0x80000000, 0xffffffff, 0x12345678, 0xdeadbeef]) {
      let n = 0;
      for (let i = 0; i < 32; i++) if (((x >>> i) & 1) !== 0) n++;
      expect(popcount32(x)).toBe(n);
      if (x !== 0) expect(lsb32(x)).toBe(31 - Math.clz32(x & -x));
    }
  });
  it("bit/isHigh address the right half and iteration is ascending", () => {
    expect(bit(31)).toBe(0x80000000);
    expect(bit(32)).toBe(1);
    expect(isHigh(31)).toBe(false);
    expect(isHigh(32)).toBe(true);
    const seen: number[] = [];
    forEachSquare((bit(3) | bit(31)) >>> 0, (bit(32) | bit(63)) >>> 0, (s) => seen.push(s));
    expect(seen).toEqual([3, 31, 32, 63]);
  });
});

describe("board and position", () => {
  it("puts, reads, clones and compares pieces on both halves", () => {
    const b = createBoard();
    putPiece(b, 3, { color: Color.White, type: PieceType.Queen });
    putPiece(b, 60, { color: Color.Black, type: PieceType.King });
    expect(pieceAt(b, 3)).toEqual({ color: Color.White, type: PieceType.Queen });
    expect(pieceAt(b, 60)).toEqual({ color: Color.Black, type: PieceType.King });
    expect(pieceAt(b, 4)).toBeNull();
    const c = cloneBoard(b);
    expect(boardsEqual(b, c)).toBe(true);
    putPiece(c, 0, { color: Color.White, type: PieceType.Rook });
    expect(boardsEqual(b, c)).toBe(false);
  });
  it("starting position has 16 pieces per side and the right pawn rows", () => {
    const { board } = startingPosition();
    for (const color of [Color.White, Color.Black]) {
      const [lo, hi] = colorOccupancy(board, color);
      expect(popcount32(lo) + popcount32(hi)).toBe(16);
    }
    expect(pieceBitboard(board, Color.White, PieceType.Pawn)).toEqual([0x0000ff00, 0]);
    expect(pieceBitboard(board, Color.Black, PieceType.Pawn)).toEqual([0, 0x00ff0000]);
  });
  it("Result helpers tag success and failure", () => {
    expect(ok(1)).toEqual({ ok: true, value: 1 });
    expect(err("x")).toEqual({ ok: false, error: "x" });
  });
});
