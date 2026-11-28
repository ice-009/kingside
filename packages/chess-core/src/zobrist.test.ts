import { describe, expect, it } from "vitest";
import vectors from "../test-vectors/zobrist.json" with { type: "json" };
import { createBoard, pieceAt, putPiece } from "./board.ts";
import { parseFen } from "./fen.ts";
import { NO_CASTLING, type Position, STANDARD_CASTLING, startingPosition } from "./position.ts";
import { squareFromName } from "./square.ts";
import { Color, type Piece, PieceType } from "./types.ts";
import {
  epHashFile,
  type Hash64,
  hashCastling,
  hashEpFile,
  hashEquals,
  hashFromBigInt,
  hashFromHex,
  hashPiece,
  hashPosition,
  hashSide,
  toBigInt,
  toHex,
  xorHash,
  ZERO_HASH,
  ZOBRIST_KEYS,
} from "./zobrist.ts";
import { POLYGLOT_HEX } from "./zobrist-keys.ts";

function fenToPosition(fen: string): Position {
  const r = parseFen(fen);
  if (!r.ok) throw new Error(`bad FEN ${fen}: ${JSON.stringify(r.error)}`);
  return r.value;
}

const hexOf = (fen: string): string => toHex(hashPosition(fenToPosition(fen)));

describe("Polyglot table", () => {
  it("has 781 sixteen-digit keys, all distinct and non-zero", () => {
    expect(POLYGLOT_HEX).toHaveLength(781);
    expect(ZOBRIST_KEYS).toHaveLength(781 * 2);
    expect(new Set(POLYGLOT_HEX).size).toBe(781);
    for (const h of POLYGLOT_HEX) expect(h).toMatch(/^[0-9a-f]{16}$/);
    expect(POLYGLOT_HEX).not.toContain("0000000000000000");
  });

  it.each(vectors.table)("entry $index is $key", ({ index, key }) => {
    expect(POLYGLOT_HEX[index]).toBe(key);
    expect(
      toHex({ hi: ZOBRIST_KEYS[2 * index] as number, lo: ZOBRIST_KEYS[2 * index + 1] as number }),
    ).toBe(key);
  });
});

describe("Polyglot spec test keys", () => {
  it("has the 9 keys published in the spec", () => expect(vectors.spec).toHaveLength(9));

  it.each(vectors.spec)("$name", ({ fen, key }) => {
    expect(hexOf(fen)).toBe(key);
  });

  it("start position is 463b96181691fc9c", () => {
    expect(toHex(hashPosition(startingPosition()))).toBe("463b96181691fc9c");
  });
});

/** Incremental update between two consecutive positions, using only the XOR-delta helpers. */
function incremental(before: Position, hash: Hash64, after: Position): Hash64 {
  let h = hash;
  for (let sq = 0; sq < 64; sq++) {
    const a = pieceAt(before.board, sq);
    const b = pieceAt(after.board, sq);
    if (a?.color === b?.color && a?.type === b?.type) continue;
    if (a) h = xorHash(h, hashPiece(a, sq));
    if (b) h = xorHash(h, hashPiece(b, sq));
  }
  h = xorHash(h, xorHash(hashCastling(before.castling), hashCastling(after.castling)));
  const e0 = epHashFile(before.board, before.turn, before.epSquare);
  const e1 = epHashFile(after.board, after.turn, after.epSquare);
  if (e0 !== null) h = xorHash(h, hashEpFile(e0));
  if (e1 !== null) h = xorHash(h, hashEpFile(e1));
  return before.turn === after.turn ? h : xorHash(h, hashSide());
}

describe("incremental updates (XOR deltas)", () => {
  it("walks the spec's move sequences and matches the full hash at every ply", () => {
    const chains = [vectors.spec.slice(0, 7), vectors.spec.slice(7)];
    for (const chain of chains) {
      let prev = fenToPosition(chain[0]?.fen as string);
      let hash = hashPosition(prev);
      for (const step of chain.slice(1)) {
        const next = fenToPosition(step.fen);
        hash = incremental(prev, hash, next);
        expect(toHex(hash)).toBe(step.key);
        expect(hashEquals(hash, hashPosition(next))).toBe(true);
        prev = next;
      }
    }
  });

  it("XOR algebra: adding a piece twice cancels, order never matters", () => {
    const p: Piece = { color: Color.Black, type: PieceType.Queen };
    const k = hashPiece(p, squareFromName("d8") as number);
    expect(hashEquals(xorHash(xorHash(ZERO_HASH, k), k), ZERO_HASH)).toBe(true);
    const a = hashPiece({ color: Color.White, type: PieceType.Pawn }, 8);
    const b = hashPiece({ color: Color.White, type: PieceType.Pawn }, 9);
    expect(hashEquals(xorHash(a, b), xorHash(b, a))).toBe(true);
  });

  it("random add/remove sequences on a board equal full recomputation", () => {
    let seed = 12345;
    const next = (n: number): number => {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      return (seed >>> 8) % n;
    };
    const squares = new Map<number, Piece>();
    let h = hashSide();
    for (let step = 0; step < 2000; step++) {
      const sq = next(64);
      const old = squares.get(sq);
      if (old) {
        h = xorHash(h, hashPiece(old, sq));
        squares.delete(sq);
      } else {
        const piece: Piece = { color: next(2) as Color, type: next(6) as PieceType };
        h = xorHash(h, hashPiece(piece, sq));
        squares.set(sq, piece);
      }
      if (step % 100 === 0) {
        const board = createBoard();
        for (const [s, p] of squares) putPiece(board, s, p);
        const pos: Position = {
          board,
          turn: Color.White,
          castling: NO_CASTLING,
          epSquare: null,
          halfmoveClock: 0,
          fullmoveNumber: 1,
        };
        expect(hashEquals(hashPosition(pos), h)).toBe(true);
      }
    }
  });
});

describe("en passant rule (Polyglot)", () => {
  it.each(vectors.enPassant)("$name", ({ fen, key, epFile }) => {
    const pos = fenToPosition(fen);
    expect(epHashFile(pos.board, pos.turn, pos.epSquare)).toBe(epFile);
    expect(toHex(hashPosition(pos))).toBe(key);
  });

  it("a FEN with an uncapturable ep square hashes like the same FEN without one", () => {
    const withEp = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1";
    const without = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";
    expect(hexOf(withEp)).toBe(hexOf(without));
  });

  it("a capturable ep square changes the hash", () => {
    const withEp = "rnbqkbnr/ppp1pppp/8/8/3pP3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 3";
    const without = "rnbqkbnr/ppp1pppp/8/8/3pP3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 3";
    expect(hexOf(withEp)).not.toBe(hexOf(without));
  });

  it("returns null when there is no ep square", () => {
    expect(epHashFile(createBoard(), Color.White, null)).toBeNull();
  });
});

describe("castling mapping", () => {
  const rights = (wk: number | null, wq: number | null, bk: number | null, bq: number | null) => ({
    white: { kingSide: wk, queenSide: wq },
    black: { kingSide: bk, queenSide: bq },
  });

  it("standard rights use Polyglot's order: white short, white long, black short, black long", () => {
    const key = (i: number): Hash64 => ({
      hi: ZOBRIST_KEYS[2 * i] as number,
      lo: ZOBRIST_KEYS[2 * i + 1] as number,
    });
    expect(hashEquals(hashCastling(rights(7, null, null, null)), key(768))).toBe(true);
    expect(hashEquals(hashCastling(rights(null, 0, null, null)), key(769))).toBe(true);
    expect(hashEquals(hashCastling(rights(null, null, 7, null)), key(770))).toBe(true);
    expect(hashEquals(hashCastling(rights(null, null, null, 0)), key(771))).toBe(true);
    expect(hashEquals(hashCastling(NO_CASTLING), ZERO_HASH)).toBe(true);
    expect(hashEquals(hashCastling(STANDARD_CASTLING), hashCastling(rights(7, 0, 7, 0)))).toBe(
      true,
    );
  });

  it("Chess960: the rook's file does not change the key, only which side it is on", () => {
    expect(hashEquals(hashCastling(rights(5, 2, 5, 2)), hashCastling(STANDARD_CASTLING))).toBe(
      true,
    );
    expect(
      hashEquals(
        hashCastling(rights(6, null, null, null)),
        hashCastling(rights(7, null, null, null)),
      ),
    ).toBe(true);
    expect(
      hashEquals(
        hashCastling(rights(6, null, null, null)),
        hashCastling(rights(null, 6, null, null)),
      ),
    ).toBe(false);
  });

  it("documents the known 960 limitation: which rook keeps the right is not hashed", () => {
    const a = hexOf("4k3/8/8/8/8/8/8/R1R1K3 w Q - 0 1");
    const b = hexOf("4k3/8/8/8/8/8/8/R1R1K3 w C - 0 1");
    expect(a).toBe(b);
  });

  it("removing one right XORs exactly that right's key", () => {
    const all = hashCastling(STANDARD_CASTLING);
    const noBlackLong = hashCastling(rights(7, 0, 7, null));
    expect(toHex(xorHash(all, noBlackLong))).toBe(POLYGLOT_HEX[771]);
  });
});

describe("what is and is not hashed", () => {
  it("ignores the move counters", () => {
    expect(hexOf("4k3/8/8/8/8/8/8/4K3 w - - 0 1")).toBe(hexOf("4k3/8/8/8/8/8/8/4K3 w - - 77 99"));
  });

  it("side to move changes the hash by exactly the turn key", () => {
    const w = hashPosition(fenToPosition("4k3/8/8/8/8/8/8/4K3 w - - 0 1"));
    const b = hashPosition(fenToPosition("4k3/8/8/8/8/8/8/4K3 b - - 0 1"));
    expect(hashEquals(xorHash(w, b), hashSide())).toBe(true);
  });
});

describe("corpus", () => {
  it.each(vectors.corpus)("matches the reference: $fen", ({ fen, key }) => {
    expect(hexOf(fen)).toBe(key);
  });

  it("has 31 positions", () => expect(vectors.corpus).toHaveLength(31));

  it.each(vectors.chess960.filter((c) => c.index % 40 === 0 || c.index === 518))(
    "Chess960 start #$index matches the reference",
    ({ fen, key }) => {
      expect(hexOf(fen)).toBe(key);
    },
  );

  it("all 960 Chess960 starts match the reference", () => {
    for (const c of vectors.chess960) expect(hexOf(c.fen), `#${c.index}`).toBe(c.key);
  });

  it("start #518 is the standard start position", () => {
    expect(vectors.chess960[518]?.key).toBe("463b96181691fc9c");
  });

  it("has no collisions among the distinct positions of the corpus plus the 960 starts", () => {
    const byFen = new Map<string, string>();
    for (const c of [...vectors.corpus, ...vectors.chess960]) byFen.set(c.fen, hexOf(c.fen));
    const keys = new Set(byFen.values());
    expect(byFen.size).toBeGreaterThanOrEqual(31 + 960 - 4); // the corpus repeats a few 960 starts
    expect(keys.size).toBe(byFen.size);
  });
});

describe("text and interop forms", () => {
  it("toHex is 16 lowercase digits, zero padded", () => {
    expect(toHex(ZERO_HASH)).toBe("0000000000000000");
    expect(toHex({ hi: 0xabcdef01, lo: 0x2 })).toBe("abcdef0100000002");
  });

  it("hex and BigInt round-trip", () => {
    const h = hashPosition(startingPosition());
    expect(toBigInt(h)).toBe(0x463b96181691fc9cn);
    expect(hashEquals(hashFromBigInt(0x463b96181691fc9cn), h)).toBe(true);
    expect(hashFromHex("463B96181691FC9C")).toEqual(h);
    expect(hashFromBigInt(-1n)).toEqual({ hi: 0xffffffff, lo: 0xffffffff });
  });

  it("hashFromHex rejects malformed input", () => {
    for (const bad of ["", "463b", "463b96181691fc9cc", "zzzz96181691fc9c", " 463b96181691fc9"]) {
      expect(hashFromHex(bad)).toBeNull();
    }
  });
});
