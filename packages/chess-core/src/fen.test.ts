import { describe, expect, it } from "vitest";
import { chess960Position } from "./chess960.ts";
import { type FenErrorCode, parseFen, STANDARD_START_FEN, toFen } from "./fen.ts";
import { positionsEqual, startingPosition } from "./position.ts";
import { squareFromName } from "./square.ts";
import { Color } from "./types.ts";

// Each entry: [fen as written, canonical X-FEN we expect back]. Canonical equals input unless noted.
const CORPUS: readonly string[] = [
  STANDARD_START_FEN,
  "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1",
  "rnbqkbnr/pp1ppppp/8/2p5/4P3/8/PPPP1PPP/RNBQKBNR w KQkq c6 0 2",
  "rnbqkbnr/pp1ppppp/8/2p5/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2",
  "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3",
  "r1bqkb1r/pppp1ppp/2n2n2/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4",
  "r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1",
  "r3k2r/8/8/8/8/8/8/R3K2R w Kq - 0 1",
  "r3k2r/8/8/8/8/8/8/R3K2R b Qk - 12 40",
  "r3k2r/8/8/8/8/8/8/R3K2R w - - 0 1",
  "4k3/8/8/8/8/8/8/4K3 w - - 0 1",
  "4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1",
  "r3k3/8/8/8/8/8/8/4K3 b q - 0 1",
  "8/8/8/8/8/8/8/k6K w - - 0 1",
  "8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1",
  "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1",
  "8/2p5/3p4/KP5r/5R1k/8/4P1P1/8 b - - 0 1",
  "rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8",
  "r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10",
  "8/8/8/8/k2Pp2Q/8/8/3K4 b - d3 0 1",
  "8/8/8/2k5/2pP4/8/B7/4K3 b - d3 0 3",
  "rnbqkbnr/ppp1pppp/8/8/3pP3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 3",
  "k7/8/8/3pP3/8/8/8/K7 w - d6 0 2",
  "7k/8/8/8/8/8/8/K7 b - - 99 150",
  "4k3/P7/8/8/8/8/p7/4K3 w - - 0 1",
  "QQQQkQQQ/QQQQQQQQ/8/8/8/8/8/K7 w - - 0 1",
  // Chess960 starts, written in X-FEN where K/Q is unambiguous...
  "bbqnnrkr/pppppppp/8/8/8/8/PPPPPPPP/BBQNNRKR w KQkq - 0 1",
  "nrkbbnqr/pppppppp/8/8/8/8/PPPPPPPP/NRKBBNQR w KQkq - 0 1",
  // ...and with a rook that is NOT the outermost one, which forces a file letter.
  "r1r1k3/8/8/8/8/8/8/R1R1K3 w Cc - 0 1",
  "4k3/8/8/8/8/8/8/1RRK2R1 w KC - 0 1",
  "rk2r3/8/8/8/8/8/8/RK2R3 b - - 5 20",
];

describe("parseFen / toFen round trip", () => {
  it("has a corpus of at least 30 positions", () => {
    expect(CORPUS.length).toBeGreaterThanOrEqual(30);
  });

  it.each(CORPUS)("round-trips %s", (fen) => {
    const parsed = parseFen(fen);
    expect(parsed.ok, JSON.stringify(parsed)).toBe(true);
    if (!parsed.ok) return;
    const out = toFen(parsed.value);
    const again = parseFen(out);
    expect(again.ok).toBe(true);
    if (again.ok) expect(positionsEqual(parsed.value, again.value)).toBe(true);
    // Shredder output parses back to the same position too.
    const shredder = parseFen(toFen(parsed.value, "shredder"));
    expect(shredder.ok).toBe(true);
    if (shredder.ok) expect(positionsEqual(parsed.value, shredder.value)).toBe(true);
  });

  it.each(CORPUS)("writes %s back byte for byte", (fen) => {
    const parsed = parseFen(fen);
    expect(parsed.ok && toFen(parsed.value)).toBe(fen);
  });

  it("normalises Shredder letters to K/Q when the rook is outermost", () => {
    const parsed = parseFen("1r2k1r1/8/8/8/8/8/8/1R2K1R1 w GBgb - 0 1");
    expect(parsed.ok && toFen(parsed.value)).toBe("1r2k1r1/8/8/8/8/8/8/1R2K1R1 w KQkq - 0 1");
  });

  it("round-trips all 960 Chess960 starts in both notations", () => {
    for (let i = 0; i < 960; i++) {
      const p = chess960Position(i);
      if (p === null) throw new Error(`no position ${i}`);
      for (const notation of ["xfen", "shredder"] as const) {
        const back = parseFen(toFen(p, notation));
        expect(back.ok && positionsEqual(p, back.value), `#${i} ${notation}`).toBe(true);
      }
    }
  });
});

describe("castling notations", () => {
  it("reads Shredder HAha as standard rights and writes KQkq in X-FEN", () => {
    const p = parseFen("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w HAha - 0 1");
    expect(p.ok && positionsEqual(p.value, startingPosition())).toBe(true);
    if (p.ok) {
      expect(toFen(p.value)).toBe(STANDARD_START_FEN);
      expect(toFen(p.value, "shredder")).toBe(
        "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w HAha - 0 1",
      );
    }
  });

  it("stores the rook file, and K means the outermost rook", () => {
    const p = parseFen("r1r1k3/8/8/8/8/8/8/R1R1K3 w Cc - 0 1");
    expect(p.ok && p.value.castling.white.queenSide).toBe(2);
    const q = parseFen("r1r1k3/8/8/8/8/8/8/R1R1K3 w Qq - 0 1");
    expect(q.ok && q.value.castling.white.queenSide).toBe(0);
  });
});

describe("parseFen state", () => {
  it("fills in every Position field", () => {
    const r = parseFen("rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b Kq e3 7 12");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.turn).toBe(Color.Black);
    expect(r.value.epSquare).toBe(squareFromName("e3"));
    expect(r.value.castling.white).toEqual({ kingSide: 7, queenSide: null });
    expect(r.value.castling.black).toEqual({ kingSide: null, queenSide: 0 });
    expect(r.value.halfmoveClock).toBe(7);
    expect(r.value.fullmoveNumber).toBe(12);
  });

  it("tolerates surrounding and repeated whitespace", () => {
    expect(parseFen(`  ${STANDARD_START_FEN.replace(" ", "   ")}\n`).ok).toBe(true);
  });
});

const K = "4k3/8/8/8/8/8/8/4K3";
const INVALID: readonly [name: string, fen: string, code: FenErrorCode, field: number][] = [
  ["empty string", "", "wrong_field_count", 0],
  ["too few fields", `${K} w`, "wrong_field_count", 2],
  ["too many fields", `${K} w - - 0 1 x`, "wrong_field_count", 6],
  ["seven ranks", "4k3/8/8/8/8/8/4K3 w - - 0 1", "invalid_rank_count", 0],
  ["nine ranks", "4k3/8/8/8/8/8/8/8/4K3 w - - 0 1", "invalid_rank_count", 0],
  ["short rank", "4k3/8/8/8/8/8/8/4K2 w - - 0 1", "invalid_rank_length", 0],
  ["long rank", "4k3/8/8/8/8/8/8/4K4 w - - 0 1", "invalid_rank_length", 0],
  ["too many pieces on a rank", "4k3/8/8/8/8/8/8/QQQQQQQQK w - - 0 1", "invalid_rank_length", 0],
  ["bad piece letter", "4k3/8/8/8/8/8/8/4K2X w - - 0 1", "invalid_piece_char", 0],
  ["digit 9", "4k3/8/8/8/8/8/8/4K3 9 w - - 0 1", "wrong_field_count", 6],
  ["digit 0", "4k3/8/8/8/8/8/8/04K3 w - - 0 1", "invalid_piece_char", 0],
  ["no white king", "4k3/8/8/8/8/8/8/8 w - - 0 1", "missing_king", 0],
  ["no black king", "8/8/8/8/8/8/8/4K3 w - - 0 1", "missing_king", 0],
  ["two white kings", "4k3/8/8/8/8/8/8/3KK3 w - - 0 1", "too_many_kings", 0],
  ["pawn on rank 8", "P3k3/8/8/8/8/8/8/4K3 w - - 0 1", "pawn_on_back_rank", 0],
  ["pawn on rank 1", "4k3/8/8/8/8/8/8/p3K3 w - - 0 1", "pawn_on_back_rank", 0],
  ["nine pawns", "4k3/8/8/8/8/PPPPPPPP/P7/4K3 w - - 0 1", "too_many_pawns", 0],
  ["seventeen pieces", "4k3/8/8/8/8/QQQQQQQQ/QQQQQQQQ/4K3 w - - 0 1", "too_many_pieces", 0],
  ["bad side to move", `${K} x - - 0 1`, "invalid_side_to_move", 1],
  ["uppercase side to move", `${K} W - - 0 1`, "invalid_side_to_move", 1],
  ["bad castling char", `${K} w Z - 0 1`, "invalid_castling", 2],
  ["castling with no rook", `${K} w K - 0 1`, "invalid_castling", 2],
  ["castling rook on wrong square", "r3k2r/8/8/8/8/8/8/R3K3 w K - 0 1", "invalid_castling", 2],
  ["duplicate castling", "r3k2r/8/8/8/8/8/8/R3K2R w KK - 0 1", "invalid_castling", 2],
  ["castling king off back rank", "r3k2r/8/8/8/8/8/4K3/R6R w K - 0 1", "invalid_castling", 2],
  ["castling letter is the king file", "r3k2r/8/8/8/8/8/8/R3K2R w E - 0 1", "invalid_castling", 2],
  ["castling field too long", "r3k2r/8/8/8/8/8/8/R3K2R w KQkqK - 0 1", "invalid_castling", 2],
  ["ep not a square", `${K} w - z9 0 1`, "invalid_en_passant", 3],
  ["ep wrong rank for side", "4k3/8/8/4Pp2/8/8/8/4K3 w - e3 0 1", "invalid_en_passant", 3],
  ["ep with no pawn that moved", "4k3/8/8/8/8/8/8/4K3 b - e3 0 1", "invalid_en_passant", 3],
  ["ep square occupied", "4k3/8/8/8/4P3/4N3/8/4K3 b - e3 0 1", "invalid_en_passant", 3],
  ["halfmove negative", `${K} w - - -1 1`, "invalid_halfmove_clock", 4],
  ["halfmove not a number", `${K} w - - x 1`, "invalid_halfmove_clock", 4],
  ["fullmove zero", `${K} w - - 0 0`, "invalid_fullmove_number", 5],
  ["fullmove fractional", `${K} w - - 0 1.5`, "invalid_fullmove_number", 5],
];

describe("parseFen errors", () => {
  it.each(INVALID)("rejects %s", (_name, fen, code, field) => {
    const r = parseFen(fen);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe(code);
      expect(r.error.field).toBe(field);
      expect(r.error.message.length).toBeGreaterThan(0);
    }
  });

  it("reports which rank is wrong", () => {
    const r = parseFen("4k3/8/8/8/8/8/8/4K2 w - - 0 1");
    expect(!r.ok && r.error.at).toBe(7);
  });

  it("never throws on garbage input", () => {
    for (const junk of [
      "\0",
      "/////// w - - 0 1",
      "💥",
      " ",
      "a b c d e f",
      "8/8/8/8/8/8/8/8 w KQkq e3 0 1",
    ]) {
      expect(() => parseFen(junk)).not.toThrow();
    }
  });
});
