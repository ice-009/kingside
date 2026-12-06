/// <reference types="node" />
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseFen } from "../fen.ts";
import type { Position } from "../position.ts";
import { play, uci, unwrap } from "../tree/fixtures.ts";
import {
  addMove,
  addNag,
  createGame,
  type Game,
  setClock,
  setComment,
  setEval,
  setShapes,
} from "../tree/index.ts";
import { gameContentDiff } from "./equal.ts";
import { type PgnParseOutput, parsePgn } from "./parser.ts";
import {
  escapeTagValue,
  type PgnWriteOptions,
  pgnTags,
  writePgn,
  writePgnGames,
} from "./writer.ts";

const VECTORS = new URL("../../test-vectors/pgn/", import.meta.url);
const fixture = (name: string): string => readFileSync(new URL(name, VECTORS), "utf8");
const fixtureNames = readdirSync(VECTORS).filter((f) => f.endsWith(".pgn"));

const okGames = (out: PgnParseOutput): Game[] => out.games.flatMap((g) => (g.ok ? [g.value] : []));
const only = (text: string): Game => {
  const games = okGames(parsePgn(text));
  expect(games).toHaveLength(1);
  return games[0] as Game;
};
const movetext = (pgn: string): string => pgn.slice(pgn.indexOf("\n\n") + 2).trimEnd();
const fen = (text: string): Position => {
  const r = parseFen(text);
  if (!r.ok) throw new Error(r.error.message);
  return r.value;
};

describe("round trip: parse(write(parse(x))) has the content of parse(x)", () => {
  it.each(fixtureNames)("%s", (name) => {
    const first = parsePgn(fixture(name));
    expect(okGames(first).length).toBeGreaterThan(0);
    for (const [i, result] of first.games.entries()) {
      if (!result.ok) continue; // a game the parser rejected has nothing to write
      const game = result.value;
      const written = writePgn(game);
      const again = parsePgn(written);
      // The output is clean PGN: the only diagnostics left are the malformed commands the source
      // already had (kept as comment text on purpose, so nothing is lost).
      const malformed = (o: PgnParseOutput, index: number) =>
        o.diagnostics.filter((d) => d.code === "invalid-command" && d.gameIndex === index).length;
      expect(
        again.diagnostics.filter((d) => d.code !== "invalid-command"),
        `${name} #${i}`,
      ).toEqual([]);
      expect(malformed(again, 0)).toBe(malformed(first, i));
      const back = okGames(again);
      expect(back).toHaveLength(1);
      expect(gameContentDiff(back[0] as Game, game), `${name} #${i}`).toBeNull();
      // From the first write on, writing is a fixed point: the same bytes again.
      expect(writePgn(back[0] as Game)).toBe(written);
    }
  });
});

describe("determinism", () => {
  it("writes byte-identical output across runs and independently parsed copies", () => {
    for (const name of fixtureNames) {
      const a = okGames(parsePgn(fixture(name)));
      const b = okGames(parsePgn(fixture(name)));
      expect(writePgnGames(a)).toBe(writePgnGames(b));
      expect(writePgnGames(a)).toBe(writePgnGames(a));
    }
  });
});

// Golden files: the exact expected output, reviewed by a human once and then pinned. A change in
// formatting shows up as a readable diff of a .pgn file. Regenerate with UPDATE_GOLDEN=1.
const GOLDEN: readonly { out: string; input: string; options?: PgnWriteOptions }[] = [
  { out: "annotated.pgn", input: "annotated.pgn" },
  {
    out: "annotated-symbolic-unwrapped.pgn",
    input: "annotated.pgn",
    options: { nags: "symbolic", maxLineLength: null },
  },
  { out: "annotated-mainline.pgn", input: "annotated.pgn", options: { mainlineOnly: true } },
  { out: "variations.pgn", input: "variations.pgn" },
  { out: "commands.pgn", input: "commands.pgn" },
  { out: "setup.pgn", input: "setup.pgn" },
  { out: "roster.pgn", input: "roster.pgn" },
];

describe("golden files (test-vectors/pgn/golden)", () => {
  it.each(GOLDEN)("$out", ({ out, input, options }) => {
    const written = writePgnGames(okGames(parsePgn(fixture(input))), options);
    const path = new URL(`golden/${out}`, VECTORS);
    if (process.env["UPDATE_GOLDEN"] === "1") writeFileSync(path, written);
    expect(written).toBe(readFileSync(path, "utf8"));
  });
});

describe("tag pairs", () => {
  it("writes the full roster first, in order, with placeholders, then the rest in input order", () => {
    const game = createGame({
      headers: { Annotator: "me", White: "Kasparov", ECO: "B90", Result: "0-1" },
      result: "1-0",
    });
    expect(pgnTags(game)).toEqual([
      ["Event", "?"],
      ["Site", "?"],
      ["Date", "????.??.??"],
      ["Round", "?"],
      ["White", "Kasparov"],
      ["Black", "?"],
      ["Result", "1-0"], // the game's result wins over a stale header
      ["Annotator", "me"],
      ["ECO", "B90"],
    ]);
  });

  it("escapes quotes and backslashes and keeps a tag on one line", () => {
    expect(escapeTagValue('say "hi" \\o/')).toBe('say \\"hi\\" \\\\o/');
    expect(escapeTagValue("two\nlines\tand tab")).toBe("two lines and tab");
    const game = createGame({ headers: { Event: 'K "O" \\ 1' } });
    expect(writePgn(game)).toContain('[Event "K \\"O\\" \\\\ 1"]');
    expect(only(writePgn(game)).headers["Event"]).toBe('K "O" \\ 1');
  });

  it("skips header names the lexer could not read back", () => {
    const game = createGame({ headers: { "Bad Name": "x", "Bad]": "y", Good_1: "z" } });
    expect(pgnTags(game).map(([n]) => n)).toEqual([
      "Event",
      "Site",
      "Date",
      "Round",
      "White",
      "Black",
      "Result",
      "Good_1",
    ]);
  });

  it("derives SetUp and FEN from the start position, not from stale headers", () => {
    const standard = createGame({ headers: { SetUp: "0" } });
    expect(writePgn(standard)).not.toContain("SetUp");
    const fromFen = createGame({ position: fen("4k3/8/8/8/8/8/8/4K2R w K - 0 1") });
    expect(writePgn(fromFen)).toContain('[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/8/4K2R w K - 0 1"]');
    // An explicit FEN tag of the standard start is kept (the author asked for it).
    const explicit = createGame({ headers: { FEN: "whatever", SetUp: "1" } });
    expect(writePgn(explicit)).toContain(
      '[FEN "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"]',
    );
  });

  it("adds Variant Chess960 only when castling needs it, and keeps an existing Variant", () => {
    const c960 = createGame({
      position: fen("bqnb1rkr/pp3ppp/3ppn2/2p5/5P2/P2P4/NPP1P1PP/BQ1BNRKR w HFhf - 2 9"),
    });
    expect(writePgn(c960)).toContain('[Variant "Chess960"]');
    const noRights = createGame({
      position: fen("bqnb1rkr/pp3ppp/3ppn2/2p5/5P2/P2P4/NPP1P1PP/BQ1BNRKR w - - 2 9"),
    });
    expect(writePgn(noRights)).not.toContain("Variant");
    const kept = createGame({
      headers: { Variant: "From Position" },
      position: fen("4k3/8/8/8/8/8/8/4K2R w K - 0 1"),
    });
    expect(writePgn(kept)).toContain('[Variant "From Position"]');
    const blackRook = createGame({ position: fen("1r2k3/8/8/8/8/8/8/4K3 w b - 0 1") });
    expect(writePgn(blackRook)).toContain('[Variant "Chess960"]');
    const kingMoved = createGame({ position: fen("r6k/8/8/8/8/8/8/4K3 w a - 0 1") });
    expect(writePgn(kingMoved)).toContain('[Variant "Chess960"]');
  });
});

describe("movetext", () => {
  it("numbers moves from the FEN's fullmove number and writes N... for a Black start", () => {
    const start = fen("4k3/8/8/8/8/8/8/4K2R b K - 3 41");
    const g = play(createGame({ position: start }), "", "e8d7", "e1g1", "d7e6");
    expect(movetext(writePgn(g.game))).toBe("41... Kd7 42. O-O Ke6 *");
  });

  it("writes an empty game as just its result", () => {
    expect(writePgn(createGame())).toMatch(/\n\n\*\n$/);
  });

  it("repeats Black's move number after a comment or a variation, never inside a run", () => {
    const g = only("1. e4 e5 {c} 2. Nf3 Nc6 (2... d6) 3. Bb5 *");
    expect(movetext(writePgn(g))).toBe("1. e4 e5 { c } 2. Nf3 Nc6 (2... d6) 3. Bb5 *");
  });

  it("writes a variation's leading comment inside the parenthesis, before the number", () => {
    const g = only("1. e4 e5 ({Sicilian} 1... c5 2. Nf3) 2. Nf3 *");
    expect(movetext(writePgn(g))).toBe("1. e4 e5 ({ Sicilian } 1... c5 2. Nf3) 2. Nf3 *");
  });

  it("writes NAGs numerically by default and symbolically on request", () => {
    let g = only("1. e4! $14 e5?! $32 2. Nf3 $146 *");
    expect(movetext(writePgn(g))).toBe("1. e4 $1 $14 e5 $6 $32 2. Nf3 $146 *");
    expect(movetext(writePgn(g, { nags: "symbolic" }))).toBe("1. e4! $14 e5?! $32 2. Nf3 $146 *");
    // Two move-assessment NAGs: one glued, the other numeric (e4!? ! would not read back).
    g = unwrap(addNag(g, g.root.children[0]?.id as string, 2)).game;
    expect(movetext(writePgn(g, { nags: "symbolic" }))).toMatch(/^1\. e4! \$2 \$14/);
    expect(gameContentDiff(only(writePgn(g, { nags: "symbolic" })), g)).toBeNull();
  });

  it("writes clock, eval and shapes as commands, eval first (Lichess order)", () => {
    let g = play(createGame(), "", "e2e4");
    g = unwrap(setClock(g.game, g.path, 61.5));
    g = unwrap(setEval(g.game, g.path, { cp: -35 }));
    g = unwrap(
      setShapes(g.game, g.path, [
        { orig: 28, dest: null, brush: "red" },
        { orig: 12, dest: 28, brush: "green" },
      ]),
    );
    g = unwrap(setComment(g.game, g.path, "after", "  space\n\nnormalised  "));
    expect(movetext(writePgn(g.game, { maxLineLength: null }))).toBe(
      "1. e4 { [%eval -0.35] [%clk 0:01:01.5] [%cal Ge2e4] [%csl Re4] space normalised } *",
    );
  });

  it("writes a comment containing } as a ; comment, so its text survives", () => {
    let g = play(createGame(), "", "e2e4", "e7e5");
    const e4 = g.path.split(".")[0] as string;
    g = unwrap(setComment(g.game, e4, "after", "a } b"));
    g = unwrap(setClock(g.game, e4, 60));
    const text = writePgn(g.game);
    expect(movetext(text)).toBe("1. e4 ; [%clk 0:01:00] a } b\n1... e5 *");
    expect(gameContentDiff(only(text), g.game)).toBeNull();
  });

  it("puts ) on its own when a variation ends with a ; comment", () => {
    let g = play(createGame(), "", "e2e4");
    const d4 = unwrap(addMove(g.game, "", uci(g.game, "", "d2d4")));
    g = unwrap(setComment(d4.game, d4.path, "after", "}"));
    const text = writePgn(g.game);
    expect(movetext(text)).toBe("1. e4 (1. d4 ; }\n) *");
    expect(gameContentDiff(only(text), g.game)).toBeNull();
  });
});

describe("line wrapping", () => {
  const long = okGames(parsePgn(fixture("annotated.pgn")))[0] as Game;

  it("keeps every line under 80 characters by default and breaks only between tokens", () => {
    const lines = movetext(writePgn(long)).split("\n");
    expect(lines.length).toBeGreaterThan(3);
    for (const l of lines) expect(l.length).toBeLessThan(80);
    // a move number never ends a line: "12." and "O-O-O" stay together
    for (const l of lines) expect(l).not.toMatch(/\d\.(\.\.)?$/);
  });

  it("honours a custom width and gives an over-long word a line of its own", () => {
    for (const width of [20, 40, 120]) {
      const text = writePgn(long, { maxLineLength: width });
      for (const l of movetext(text).split("\n")) {
        // only a ; comment (unbreakable to the end of its line) may run over
        if (!l.includes(";")) expect(l.length).toBeLessThanOrEqual(width);
      }
      expect(gameContentDiff(only(text), long)).toBeNull();
    }
    let g = play(createGame(), "", "e2e4");
    g = unwrap(setComment(g.game, g.path, "after", `${"x".repeat(100)} y`));
    expect(movetext(writePgn(g.game))).toBe(`1. e4\n{ ${"x".repeat(100)}\ny } *`);
  });

  it("writes the movetext on one line when unwrapped (a ; comment still ends its line)", () => {
    const lines = movetext(writePgn(long, { maxLineLength: null })).split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/; White sacrifices again } and wins$/);
  });

  it("never starts a comment line with a tag-pair look-alike or a % escape", () => {
    let g = play(createGame(), "", "e2e4");
    g = unwrap(setComment(g.game, g.path, "after", 'see [Event "x"] % here'));
    for (const width of [8, 10, 12, 14, 16, 20]) {
      const text = writePgn(g.game, { maxLineLength: width });
      expect(text.slice(text.indexOf("\n\n"))).not.toMatch(/\n(\[Event|%)/);
      expect(gameContentDiff(only(text), g.game), `width ${width}`).toBeNull();
    }
  });
});

describe("stripping options", () => {
  const rich = only(fixture("annotated.pgn").replace("6. Bc4 {", "6. Bc4 {[%clk 0:01:00] "));

  it("stripComments drops text, evals and shapes but keeps clocks", () => {
    const text = movetext(writePgn(rich, { stripComments: true }));
    expect(text).not.toMatch(/Opera|%eval|%cal|%csl/);
    expect(text).toContain("{ [%clk 0:01:00] }");
    expect(text).toContain("(3... exd4");
  });

  it("stripClocks drops only clocks", () => {
    const text = movetext(writePgn(rich, { stripClocks: true }));
    expect(text).not.toContain("%clk");
    expect(text).toContain("[%cal");
  });

  it("stripVariations keeps the mainline with its annotations", () => {
    const text = movetext(writePgn(rich, { stripVariations: true }));
    expect(text).not.toContain("(");
    expect(text).toContain("Bg4 $6 { This pin");
  });

  it("mainlineOnly writes the bare score", () => {
    const text = movetext(writePgn(rich, { mainlineOnly: true }));
    expect(text).toMatch(/^1\. e4 e5 2\. Nf3 d6 3\. d4 Bg4 4\. dxe5/);
    expect(text).not.toMatch(/[{(;$]/);
    expect(text.endsWith("17. Rd8# 1-0")).toBe(true);
  });
});
