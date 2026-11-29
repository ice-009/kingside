import { describe, expect, it } from "vitest";
import { parseFen, STANDARD_START_FEN } from "./fen.ts";
import { type Move, MoveFlag, movesEqual, moveToUci } from "./move.ts";
import { legalMoves, makeMove } from "./movegen.ts";
import { moveToLan, moveToSan, parseSan, parseUci } from "./notation.ts";
import { CHESS960_PERFT, STANDARD_PERFT } from "./perft-positions.ts";
import type { Position } from "./position.ts";
import { squareFromName } from "./square.ts";

function pos(fen: string): Position {
  const r = parseFen(fen);
  if (!r.ok) throw new Error(`bad fen ${fen}`);
  return r.value;
}

/** Plays the SAN and returns the move, failing the test with the parser's message otherwise. */
function san(fen: string, text: string): Move {
  const r = parseSan(pos(fen), text);
  if (!r.ok) throw new Error(r.error.message);
  return r.value;
}

const START = STANDARD_START_FEN;

describe("moveToSan: disambiguation", () => {
  const cases: [string, string, string, string][] = [
    ["no clash", START, "g1f3", "Nf3"],
    ["pawn push", START, "e2e4", "e4"],
    ["file", "4k3/8/8/8/8/8/8/1N3N1K w - - 0 1", "b1d2", "Nbd2"],
    ["file (other knight)", "4k3/8/8/8/8/8/8/1N3N1K w - - 0 1", "f1d2", "Nfd2"],
    ["rank", "4k3/8/8/R7/8/8/8/R3K3 w - - 0 1", "a1a3", "R1a3"],
    ["rank (other rook)", "4k3/8/8/R7/8/8/8/R3K3 w - - 0 1", "a5a3", "R5a3"],
    ["both: three queens, from-square", "1k6/8/8/8/4Q2Q/K7/8/7Q w - - 0 1", "h4e1", "Qh4e1"],
    ["both: three queens, rank only", "1k6/8/8/8/4Q2Q/K7/8/7Q w - - 0 1", "h1e1", "Q1e1"],
    ["both: three queens, file only", "1k6/8/8/8/4Q2Q/K7/8/7Q w - - 0 1", "e4e1", "Qee1"],
    ["pinned piece is not a clash", "4r1k1/8/8/8/8/4N3/8/N3K3 w - - 0 1", "a1c2", "Nc2"],
    ["capture with file", "4k3/8/8/8/8/8/8/1N3n1K w - - 0 1", "b1d2", "Nd2"],
  ];
  it.each(cases)("%s", (_name, fen, uci, expected) => {
    const p = pos(fen);
    const m = parseUci(p, uci);
    expect(m.ok).toBe(true);
    if (m.ok) expect(moveToSan(p, m.value)).toBe(expected);
  });

  it("four knights needing both file and rank hints round trip", () => {
    const fen = "4k3/8/8/8/8/1N1N4/8/1N1NK3 w - - 0 1"; // all four reach c5? b3,d3 -> c5; b1,d1 do not
    const p = pos(fen);
    for (const m of legalMoves(p)) {
      const r = parseSan(p, moveToSan(p, m));
      expect(r.ok && movesEqual(r.value, m)).toBe(true);
    }
  });
});

describe("moveToSan: special moves and suffixes", () => {
  it("writes captures, en passant, promotions and castling", () => {
    expect(
      moveToSan(
        pos("4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2"),
        san("4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2", "exd6"),
      ),
    ).toBe("exd6");
    const promo = "1n2k3/P7/8/8/8/8/8/4K3 w - - 0 1";
    expect(moveToSan(pos(promo), san(promo, "axb8=N"))).toBe("axb8=N");
    const promoCheck = "4k3/P7/8/8/8/8/8/4K3 w - - 0 1";
    expect(moveToSan(pos(promoCheck), san(promoCheck, "a8=Q+"))).toBe("a8=Q+");
    expect(moveToSan(pos(promo), san(promo, "a8=N"))).toBe("a8=N");
    const castle = "r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1";
    expect(moveToSan(pos(castle), san(castle, "O-O"))).toBe("O-O");
    expect(moveToSan(pos(castle), san(castle, "O-O-O"))).toBe("O-O-O");
  });

  it("adds + for check and # for mate, and can omit them", () => {
    const check = "4k3/8/8/8/8/8/8/4K2R w - - 0 1";
    const rh8 = san(check, "Rh8");
    expect(moveToSan(pos(check), rh8)).toBe("Rh8+");
    expect(moveToSan(pos(check), rh8, { suffix: false })).toBe("Rh8");
    const mate = "7k/8/5QK1/8/8/8/8/8 w - - 0 1";
    expect(moveToSan(pos(mate), san(mate, "Qg7"))).toBe("Qg7#");
  });

  it("castling can give check", () => {
    const fen = "5k2/8/8/8/8/8/8/4K2R w K - 0 1";
    expect(moveToSan(pos(fen), san(fen, "O-O"))).toBe("O-O+");
  });

  it("rejects a move that is not from the side to move", () => {
    const p = pos(START);
    expect(() =>
      moveToSan(p, { from: squareFromName("e4") as number, to: 0, promotion: null, flag: 0 }),
    ).toThrow(RangeError);
    expect(() =>
      moveToSan(p, { from: squareFromName("e7") as number, to: 0, promotion: null, flag: 0 }),
    ).toThrow(RangeError);
  });
});

describe("moveToLan", () => {
  it("spells out the from-square", () => {
    const p = pos(START);
    expect(moveToLan(p, san(START, "Nf3"))).toBe("Ng1-f3");
    expect(moveToLan(p, san(START, "e4"))).toBe("e2-e4");
    const cap = "4k3/8/8/3p4/4P3/5N2/8/4K3 w - - 0 1";
    expect(moveToLan(pos(cap), san(cap, "exd5"))).toBe("e4xd5");
    expect(moveToLan(pos(cap), san(cap, "Ne5"))).toBe("Nf3-e5");
    const promo = "4k3/P7/8/8/8/8/8/4K3 w - - 0 1";
    expect(moveToLan(pos(promo), san(promo, "a8=Q"))).toBe("a7-a8=Q+");
    const castle = "r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1";
    expect(moveToLan(pos(castle), san(castle, "O-O-O"))).toBe("O-O-O");
  });
});

describe("parseSan: lenient input", () => {
  const castle = "r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1";
  const promo = "1n2k3/P7/8/8/8/8/8/4K3 w - - 0 1";
  const cases: [string, string, string, string][] = [
    ["0-0", castle, "0-0", "O-O"],
    ["0-0-0", castle, "0-0-0", "O-O-O"],
    ["o-o", castle, "o-o", "O-O"],
    ["castling with check mark", castle, "O-O+", "O-O"],
    ["promotion without =", promo, "a8Q", "a8=Q"],
    ["promotion lowercase", promo, "a8q", "a8=Q"],
    ["promotion with parens", promo, "a8(Q)", "a8=Q"],
    ["promotion capture without =", promo, "axb8N", "axb8=N"],
    ["missing check suffix", "4k3/8/8/8/8/8/8/4K2R w - - 0 1", "Rh8", "Rh8+"],
    ["wrong suffix", START, "e4#", "e4"],
    ["annotations", START, "e4!?", "e4"],
    ["annotation after check", "4k3/8/8/8/8/8/8/4K2R w - - 0 1", "Rh8+!!", "Rh8+"],
    ["pawn letter", START, "Pe4", "e4"],
    ["superfluous x is ignored", START, "Nxf3", "Nf3"],
    ["LAN", START, "Ng1-f3", "Nf3"],
    ["pure coordinate pawn", START, "e2e4", "e4"],
    ["surrounding whitespace", START, "  Nf3 ", "Nf3"],
    ["en passant tag", "4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2", "exd6 e.p.", "exd6"],
    ["unicode minus in castling", castle, "O‑O", "O-O"],
    ["redundant disambiguation", "4k3/8/8/8/8/8/8/1N3N1K w - - 0 1", "Nb1d2", "Nbd2"],
  ];
  it.each(cases)("%s", (_name, fen, input, canonical) => {
    const p = pos(fen);
    const r = parseSan(p, input);
    expect(r.ok, r.ok ? "" : r.error.message).toBe(true);
    if (r.ok) expect(moveToSan(p, r.value)).toBe(canonical);
  });

  it("black castling", () => {
    const fen = "r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 1";
    expect(moveToUci(san(fen, "0-0"), false)).toBe("e8g8");
    expect(moveToUci(san(fen, "O-O-O"), false)).toBe("e8c8");
  });
});

describe("parseSan: typed errors", () => {
  const knights = "4k3/8/8/8/8/8/8/1N3N1K w - - 0 1";
  it("ambiguous names every candidate", () => {
    const r = parseSan(pos(knights), "Nd2");
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.code).toBe("ambiguous");
    expect(r.error.candidates.map((m) => moveToUci(m))).toEqual(["b1d2", "f1d2"]);
    expect(r.error.message).toContain("Nbd2");
    expect(r.error.message).toContain("Nfd2");
  });

  it.each([
    ["Ke5", "illegal"],
    ["e5", "illegal"],
    ["Nb1d2", "ok"],
    ["Ng2", "illegal"],
    ["O-O", "illegal"],
    ["O-O-O", "illegal"],
    ["", "unparseable"],
    ["hello", "unparseable"],
    ["Z9", "unparseable"],
    ["Nf9", "unparseable"],
    ["Nd2=Q", "unparseable"],
  ])("%j -> %s", (text, code) => {
    const r = parseSan(pos(knights), text);
    expect(r.ok ? "ok" : r.error.code).toBe(code);
  });

  it("requires a promotion piece on the last rank", () => {
    const r = parseSan(pos("4k3/P7/8/8/8/8/8/4K3 w - - 0 1"), "a8");
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe("illegal");
      expect(r.error.message).toContain("promotion");
    }
  });

  it("rejects a promotion on a move that does not promote", () => {
    expect(parseSan(pos(START), "e4=Q").ok).toBe(false);
  });

  it("keeps the input on the error", () => {
    const r = parseSan(pos(START), "Qh5");
    expect(!r.ok && r.error.input).toBe("Qh5");
  });
});

describe("UCI", () => {
  it("parses plain moves and promotions", () => {
    expect(
      moveToUci(
        parseUci(pos(START), "e2e4").ok
          ? (parseUci(pos(START), "e2e4") as { value: Move }).value
          : (null as never),
      ),
    ).toBe("e2e4");
    const promo = pos("4k3/P7/8/8/8/8/8/4K3 w - - 0 1");
    const r = parseUci(promo, "a7a8q");
    expect(r.ok && r.value.promotion).toBe(4);
    expect(parseUci(promo, "a7a8N").ok).toBe(true);
    expect(parseUci(promo, "a7a8").ok).toBe(false);
  });

  it("standard castling accepts e1g1 and e1h1", () => {
    const p = pos("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1");
    for (const text of ["e1g1", "e1h1"]) {
      const r = parseUci(p, text);
      expect(r.ok && r.value.flag).toBe(MoveFlag.Castle);
      expect(r.ok && r.value.to).toBe(squareFromName("h1"));
    }
    const q = parseUci(p, "e1c1");
    expect(q.ok && q.value.to).toBe(squareFromName("a1"));
    expect(moveToUci(q.ok ? q.value : (null as never))).toBe("e1c1");
    expect(moveToUci(q.ok ? q.value : (null as never), true)).toBe("e1a1");
  });

  it("Chess960 castling is king-takes-rook only", () => {
    const fen = "4k3/8/8/8/8/8/8/1R1K1R2 w FB - 0 1";
    const p = pos(fen);
    expect(parseUci(p, "d1f1", { chess960: true }).ok).toBe(true);
    expect(parseUci(p, "d1g1").ok).toBe(true); // standard form: king destination
    expect(parseUci(p, "d1g1", { chess960: true }).ok).toBe(false);
    expect(parseUci(p, "d1b1", { chess960: true }).ok).toBe(true);
    expect(parseUci(p, "d1c1").ok).toBe(true); // queen-side destination
    // plain king move wins when the castle destination is next door
    const near = pos("4k3/8/8/8/8/8/8/5K1R w H - 0 1");
    const plain = parseUci(near, "f1g1");
    expect(plain.ok && plain.value.flag).toBe(MoveFlag.Normal);
    const castle = parseUci(near, "f1h1", { chess960: true });
    expect(castle.ok && castle.value.flag).toBe(MoveFlag.Castle);
  });

  it("reports unparseable and illegal input", () => {
    const p = pos(START);
    const bad = parseUci(p, "e2e9");
    expect(!bad.ok && bad.error.code).toBe("unparseable");
    const illegal = parseUci(p, "e2e5");
    expect(!illegal.ok && illegal.error.code).toBe("illegal");
    expect(!illegal.ok && illegal.error.input).toBe("e2e5");
  });
});

describe("round trip over every legal move of the perft corpus", () => {
  // Root plus all of its children: wide coverage of promotions, castling, en passant and
  // multi-piece disambiguation without needing a PGN database.
  const corpus = [
    ...STANDARD_PERFT.map((c) => ({ ...c, chess960: false })),
    ...CHESS960_PERFT.map((c) => ({ ...c, chess960: true })),
  ];

  it.each(corpus)("$name", ({ fen, chess960 }) => {
    const root = pos(fen);
    const positions = [root];
    for (const m of legalMoves(root)) positions.push(makeMove(root, m));
    let moves = 0;
    for (const p of positions) {
      const sans = new Set<string>();
      for (const m of legalMoves(p)) {
        moves++;
        const s = moveToSan(p, m);
        expect(sans.has(s), `duplicate SAN ${s}`).toBe(false);
        sans.add(s);
        const bySan = parseSan(p, s);
        expect(bySan.ok && movesEqual(bySan.value, m), `SAN ${s}`).toBe(true);
        const byLan = parseSan(p, moveToLan(p, m));
        expect(byLan.ok && movesEqual(byLan.value, m), `LAN ${moveToLan(p, m)}`).toBe(true);
        const u = moveToUci(m, chess960);
        const byUci = parseUci(p, u, { chess960 });
        expect(byUci.ok && movesEqual(byUci.value, m), `UCI ${u}`).toBe(true);
        // Without suffixes the text is still canonical and still parses.
        const bare = parseSan(p, moveToSan(p, m, { suffix: false }));
        expect(bare.ok && movesEqual(bare.value, m)).toBe(true);
      }
    }
    expect(moves).toBeGreaterThan(20);
  });
});
