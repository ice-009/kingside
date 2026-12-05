import { describe, expect, it } from "vitest";
import { type FenErrorCode, parseFen, repairFen, STANDARD_START_FEN, toFen } from "./fen.ts";
import { positionsEqual } from "./position.ts";

const START = STANDARD_START_FEN;
const E4 = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1";
const K = "4k3/8/8/8/8/8/8/4K3";

// [name, input, canonical FEN after repair, repair codes in order]
const REPAIRS: readonly [string, string, string, readonly FenErrorCode[]][] = [
  ["placement only", K, `${K} w - - 0 1`, ["wrong_field_count"]],
  ["placement and side", `${K} b`, `${K} b - - 0 1`, ["wrong_field_count"]],
  ["EPD's four fields", E4.replace(" 0 1", ""), E4, ["wrong_field_count"]],
  ["five fields", `${K} w - - 3`, `${K} w - - 3 1`, ["wrong_field_count"]],
  ["underscores (Lichess URL)", START.replaceAll(" ", "_"), START, ["wrong_field_count"]],
  ["underscores and missing fields", `${K}_b`, `${K} b - - 0 1`, ["wrong_field_count"]],
  ["uppercase side to move", `${K} W - - 0 1`, `${K} w - - 0 1`, ["invalid_side_to_move"]],
  [
    "stale castling rights after rooks moved",
    "r3k3/8/8/8/8/8/8/4K2R w KQkq - 0 1",
    "r3k3/8/8/8/8/8/8/4K2R w Kq - 0 1",
    ["invalid_castling", "invalid_castling"],
  ],
  [
    "castling claimed with the king off its back rank",
    "r3k2r/8/8/8/8/8/4K3/R6R w KQkq - 0 1",
    "r3k2r/8/8/8/8/8/4K3/R6R w kq - 0 1",
    ["invalid_castling", "invalid_castling"],
  ],
  [
    "duplicate castling letter",
    "r3k2r/8/8/8/8/8/8/R3K2R w KKQkq - 0 1",
    "r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1",
    ["invalid_castling"],
  ],
  [
    "junk in the castling field",
    "r3k2r/8/8/8/8/8/8/R3K2R w KQ?kq - 0 1",
    "r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1",
    ["invalid_castling"],
  ],
  [
    "castling field of only junk",
    `${K} w KQkq - 0 1`,
    `${K} w - - 0 1`,
    Array(4).fill("invalid_castling"),
  ],
  ["en passant with no pawn", `${K} b - e3 0 1`, `${K} b - - 0 1`, ["invalid_en_passant"]],
  [
    "en passant on the wrong rank",
    "4k3/8/8/4Pp2/8/8/8/4K3 w - e3 0 1",
    "4k3/8/8/4Pp2/8/8/8/4K3 w - - 0 1",
    ["invalid_en_passant"],
  ],
  ["en passant not a square", `${K} w - z9 0 1`, `${K} w - - 0 1`, ["invalid_en_passant"]],
  ["negative halfmove clock", `${K} w - - -1 1`, `${K} w - - 0 1`, ["invalid_halfmove_clock"]],
  ["fullmove number 0", `${K} w - - 0 0`, `${K} w - - 0 1`, ["invalid_fullmove_number"]],
  [
    "several problems at once, reported in field order",
    "r3k3/8/8/8/8/8/8/4K2R_W_KQkq_e6",
    "r3k3/8/8/8/8/8/8/4K2R w Kq - 0 1",
    [
      "wrong_field_count",
      "invalid_side_to_move",
      "invalid_castling",
      "invalid_castling",
      "invalid_en_passant",
    ],
  ],
];

describe("repairFen", () => {
  it.each(REPAIRS)("repairs %s", (_name, input, canonical, codes) => {
    const r = repairFen(input);
    expect(r.ok, JSON.stringify(r)).toBe(true);
    if (!r.ok) return;
    expect(toFen(r.value.position)).toBe(canonical);
    expect(r.value.repairs.map((x) => x.code)).toEqual(codes);
    for (const repair of r.value.repairs) expect(repair.message.length).toBeGreaterThan(0);
  });

  it.each(REPAIRS)(
    "strict mode still rejects %s with the code lenient mode reports",
    (_n, input, _c, codes) => {
      const r = parseFen(input);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe(codes[0]);
    },
  );

  it.each(REPAIRS)("output of %s is strict-valid and needs no further repair", (_n, input) => {
    const first = repairFen(input);
    if (!first.ok) throw new Error(first.error.message);
    const fen = toFen(first.value.position);
    expect(parseFen(fen).ok).toBe(true);
    const second = repairFen(fen);
    expect(second.ok && second.value.repairs).toEqual([]);
  });

  it("reports nothing for a FEN that is already valid", () => {
    for (const fen of [START, E4, "r1r1k3/8/8/8/8/8/8/R1R1K3 w Cc - 0 1"]) {
      const r = repairFen(fen);
      expect(r.ok && r.value.repairs).toEqual([]);
      const strict = parseFen(fen);
      expect(r.ok && strict.ok && positionsEqual(r.value.position, strict.value)).toBe(true);
    }
  });

  it("never adds a castling right the input did not claim", () => {
    const r = repairFen("r3k2r/8/8/8/8/8/8/R3K2R");
    expect(r.ok && toFen(r.value.position)).toBe("r3k2r/8/8/8/8/8/8/R3K2R w - - 0 1");
  });
});

// Lenient mode must not guess a position: every placement error is still an error.
const STILL_REJECTED: readonly [string, string, FenErrorCode][] = [
  ["empty string", "", "wrong_field_count"],
  ["only whitespace", "  \n", "wrong_field_count"],
  ["seven fields (which six are the FEN?)", `${K} w - - 0 1 extra`, "wrong_field_count"],
  ["EPD with an operation (exactly six fields)", `${K} w - - bm Ke2;`, "invalid_halfmove_clock"],
  ["fractional fullmove number", `${K} w - - 0 1.5`, "invalid_fullmove_number"],
  ["seven ranks", "4k3/8/8/8/8/8/4K3", "invalid_rank_count"],
  ["short rank", "4k3/8/8/8/8/8/8/4K2", "invalid_rank_length"],
  ["bad piece letter", "4k3/8/8/8/8/8/8/4K2X", "invalid_piece_char"],
  ["no white king", "4k3/8/8/8/8/8/8/8", "missing_king"],
  ["two kings", "4k3/8/8/8/8/8/8/3KK3", "too_many_kings"],
  ["pawn on the back rank", "P3k3/8/8/8/8/8/8/4K3", "pawn_on_back_rank"],
  ["nine pawns", "4k3/8/8/8/8/PPPPPPPP/P7/4K3", "too_many_pawns"],
  ["unknown side to move", `${K} x - - 0 1`, "invalid_side_to_move"],
];

describe("lenient mode limits", () => {
  it.each(STILL_REJECTED)("rejects %s", (_name, input, code) => {
    const r = repairFen(input);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe(code);
  });

  it("never throws on garbage", () => {
    for (const junk of [
      "\0",
      "_",
      "___",
      "💥",
      "/////// w",
      "a_b_c_d_e_f",
      "8/8/8/8/8/8/8/8_w_KQkq_e3",
    ]) {
      expect(() => repairFen(junk)).not.toThrow();
      expect(() => parseFen(junk, { mode: "lenient" })).not.toThrow();
    }
  });
});

describe("parseFen modes", () => {
  it("is strict by default", () => {
    expect(parseFen(K).ok).toBe(false);
    expect(parseFen(K, { mode: "strict" }).ok).toBe(false);
  });

  it("lenient mode returns the repaired position", () => {
    const lenient = parseFen("r3k3/8/8/8/8/8/8/4K2R w KQkq - 0 0", { mode: "lenient" });
    const strict = parseFen("r3k3/8/8/8/8/8/8/4K2R w Kq - 0 1");
    expect(lenient.ok && strict.ok && positionsEqual(lenient.value, strict.value)).toBe(true);
  });
});

describe("toFen legalEpOnly", () => {
  it("drops an en passant square no pawn can use, so equal positions get equal FEN", () => {
    const r = parseFen(E4);
    expect(r.ok && toFen(r.value, "xfen", { legalEpOnly: true })).toBe(E4.replace("e3", "-"));
  });

  it("keeps it when a capture is legal", () => {
    const fen = "k7/8/8/3pP3/8/8/8/K7 w - d6 0 2";
    const r = parseFen(fen);
    expect(r.ok && toFen(r.value, "xfen", { legalEpOnly: true })).toBe(fen);
  });
});

// Small deterministic PRNG (mulberry32, as in roundtrip.test.ts) so a failure is reproducible.
function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("repair invariants on mutated input", () => {
  const SEEDS = [
    START,
    E4,
    "r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1",
    "r1r1k3/8/8/8/8/8/8/R1R1K3 w Cc - 0 1",
    "k7/8/8/3pP3/8/8/8/K7 w - d6 0 2",
    "bbqnnrkr/pppppppp/8/8/8/8/PPPPPPPP/BBQNNRKR w KQkq - 0 1",
  ];
  const CASTLING_CHARS = "KQkqABCDEFGHabcdefgh-?";
  const EP = ["-", "e3", "e6", "d6", "a1", "z9", "c3"];
  const COUNTERS = ["0", "1", "-1", "-7", "42", "1.5", "x"];

  it("10k mutations: never throws; repaired output is strict-valid and repair is idempotent", () => {
    const rand = rng(0xfe11);
    const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)] as T;
    let repaired = 0;
    for (let i = 0; i < 10_000; i++) {
      const fields = pick(SEEDS).split(" ");
      if (rand() < 0.3) fields[1] = pick(["w", "b", "W", "B", "x"]);
      if (rand() < 0.4) {
        fields[2] = Array.from({ length: 1 + Math.floor(rand() * 5) }, () =>
          pick([...CASTLING_CHARS]),
        ).join("");
      }
      if (rand() < 0.4) fields[3] = pick(EP);
      if (rand() < 0.3) fields[4] = pick(COUNTERS);
      if (rand() < 0.3) fields[5] = pick(COUNTERS);
      const kept = fields.slice(0, rand() < 0.3 ? 1 + Math.floor(rand() * 6) : 6);
      const input = kept.join(rand() < 0.2 ? "_" : " ");

      const r = repairFen(input);
      if (!r.ok) continue;
      if (r.value.repairs.length > 0) repaired++;
      const fen = toFen(r.value.position);
      expect(parseFen(fen).ok, `${input} -> ${fen}`).toBe(true);
      const again = repairFen(fen);
      expect(again.ok && again.value.repairs, `${input} -> ${fen}`).toEqual([]);
      // Repair only ever removes castling rights; it never grants one the input did not write.
      const claimed = kept[2] ?? "-";
      if (claimed === "-") expect(fen.split(" ")[2]).toBe("-");
    }
    // The generator must actually exercise the repair paths, or this test proves nothing.
    expect(repaired).toBeGreaterThan(3_000);
  });
});
