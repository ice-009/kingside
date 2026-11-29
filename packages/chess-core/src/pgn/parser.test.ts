/// <reference types="node" />
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { moveToUci } from "../move.ts";
import { squareFromName } from "../square.ts";
import { type Game, mainline, type Node, nodeAt, walk } from "../tree/index.ts";
import { decodePgn, PgnReader, parsePgn } from "./parser.ts";

const fixture = (name: string): string =>
  readFileSync(new URL(`../../test-vectors/pgn/${name}`, import.meta.url), "utf8");

function gameAt(out: ReturnType<typeof parsePgn>, i: number): Game {
  const r = out.games[i];
  if (r === undefined || !r.ok) throw new Error(`game ${i} is not ok: ${JSON.stringify(r)}`);
  return r.value;
}
const uciLine = (g: Game): string =>
  [...mainline(g)]
    .map((v) => (v.node.move === null ? "" : moveToUci(v.node.move)))
    .filter(Boolean)
    .join(" ");
const find = (g: Game, uci: string, nth = 0): Node => {
  const hits = [...walk(g)].filter((v) => v.node.move !== null && moveToUci(v.node.move) === uci);
  return (hits[nth] as { node: Node }).node;
};
const codes = (out: ReturnType<typeof parsePgn>) => out.diagnostics.map((d) => d.code);

describe("headers and the Seven Tag Roster", () => {
  const out = parsePgn(fixture("roster.pgn"));

  it("reads two games with every tag, escapes included", () => {
    expect(out.games).toHaveLength(2);
    const g = gameAt(out, 0);
    expect(g.headers).toMatchObject({
      Event: 'Kingside "Open" 2026',
      Site: "Pune, IN",
      Date: "2026.03.14",
      Round: "3",
      White: "O'Brien, Aoife \\ Jr.",
      Black: "Zhang, Wei",
      Result: "1-0",
      WhiteElo: "2410",
      Annotator: "hand-written",
    });
    expect(g.result).toBe("1-0");
    expect(uciLine(g)).toBe("e2e4 e7e5 d1h5 b8c6 f1c4 g8f6 h5f7");
  });

  it("keeps the first of a duplicated tag and warns", () => {
    expect(gameAt(out, 0).headers["Event"]).toContain("Kingside");
    expect(out.diagnostics).toMatchObject([
      { code: "duplicate-tag", severity: "warning", gameIndex: 0, line: 10 },
    ]);
  });

  it("reads compact numbering and a drawn result", () => {
    const g = gameAt(out, 1);
    expect(g.result).toBe("1/2-1/2");
    expect([...mainline(g)]).toHaveLength(15);
  });
});

describe("variations, comments and NAGs", () => {
  const out = parsePgn(fixture("variations.pgn"));
  const g = gameAt(out, 0);

  it("parses without a single diagnostic", () => {
    expect(out.diagnostics).toEqual([]);
    expect(g.result).toBe("1-0");
  });

  it("builds the mainline and nested variations as children in order", () => {
    expect(uciLine(g)).toBe("e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4");
    const e4 = find(g, "e2e4");
    expect(e4.children.map((c) => moveToUci(c.move as never))).toEqual(["e7e5", "c7c5"]);
    const c5 = find(g, "c7c5");
    const nf3 = c5.children[0] as Node;
    expect(nf3.children.map((c) => moveToUci(c.move as never))).toEqual(["d7d6"]);
    // "(2. c3 $5)" is an alternative to 2. Nf3, so a second child of c5.
    expect(c5.children.map((c) => moveToUci(c.move as never))).toEqual(["g1f3", "c2c3"]);
    expect((c5.children[1] as Node).nags).toEqual([5]);
    const a6 = find(g, "a7a6");
    expect(a6.children.map((c) => moveToUci(c.move as never))).toEqual(["b5a4"]);
    const bb5 = find(g, "f1b5");
    expect(bb5.children.map((c) => moveToUci(c.move as never))).toEqual(["a7a6", "g8f6"]);
    const nxe4 = find(g, "f6e4");
    expect(nxe4.children).toHaveLength(0);
    expect((nodeAt(g, "") as Node).children).toHaveLength(1);
    // (4... Bc5) is an alternative to 4... Nxe4: a sibling of it under 4. O-O.
    const castle = find(g, "e1g1");
    expect(castle.children.map((c) => moveToUci(c.move as never))).toEqual(["f6e4", "f8c5"]);
  });

  it("attaches comments and NAGs to the right nodes", () => {
    expect(g.root.comments.after).toBe("Opening comment");
    expect(find(g, "e2e4").comments.after).toBe("best by test");
    expect(find(g, "e7e5").nags).toEqual([1]);
    expect(find(g, "c7c5").comments.after).toBe("Sicilian");
    expect(find(g, "b8c6").comments.after).toBe("line comment");
    expect(find(g, "f1b5").nags).toEqual([5]); // !?
    expect(find(g, "a7a6").nags).toEqual([6]); // ?!
  });

  it("maps every !/? suffix to its NAG and $n passes through", () => {
    const moves = ["e4!", "e5?", "Nf3!!", "Nc6??", "Bb5!?", "a6?!"];
    const pgn = `1. ${moves[0]} ${moves[1]} 2. ${moves[2]} ${moves[3]} 3. ${moves[4]} ${moves[5]} $140 $140 *`;
    const game = gameAt(parsePgn(pgn), 0);
    expect([...mainline(game)].slice(1).map((v) => v.node.nags)).toEqual([
      [1],
      [2],
      [3],
      [4],
      [5],
      [6, 140],
    ]);
  });

  it("maps plain-text evaluation symbols to NAGs", () => {
    const game = gameAt(parsePgn("1. e4 +/- e5 = 2. Nf3 +- *"), 0);
    expect([...mainline(game)].slice(1).map((v) => v.node.nags)).toEqual([[16], [10], [18]]);
  });

  it("puts a comment before a variation's first move in `before`", () => {
    const game = gameAt(parsePgn("1. e4 e5 (1... {alternative} c5) *"), 0);
    expect(find(game, "c7c5").comments).toEqual({ before: "alternative", after: "" });
  });

  it("joins several comments on one move", () => {
    const game = gameAt(parsePgn("1. e4 {a} {b} ;c\n e5 *"), 0);
    expect(find(game, "e2e4").comments.after).toBe("a b c");
  });
});

describe("comment commands in the tree", () => {
  const out = parsePgn(fixture("commands.pgn"));

  it("fills clock, eval and shapes and strips the commands from the text", () => {
    const g = gameAt(out, 0);
    const [e4, c5, nf3] = [...mainline(g)].slice(1).map((v) => v.node);
    expect(e4).toMatchObject({ eval: { cp: 17 }, clock: 180, comments: { after: "" } });
    expect(c5).toMatchObject({ eval: { cp: 35 }, clock: 179 });
    expect(nf3).toMatchObject({ eval: { mate: 3 }, clock: 178, comments: { after: "good" } });
  });

  it("reads chess.com fractional clocks and ChessBase shapes, keeping unknown commands and emt", () => {
    const g = gameAt(out, 1);
    const [d4, d5, c4] = [...mainline(g)].slice(1).map((v) => v.node);
    expect(d4?.clock).toBe(598.7);
    expect(d5?.clock).toBe(597.1);
    expect(c4?.shapes).toEqual([
      { orig: squareFromName("d4"), dest: null, brush: "red" },
      { orig: squareFromName("d5"), dest: null, brush: "green" },
      { orig: squareFromName("c4"), dest: squareFromName("d5"), brush: "green" },
      { orig: squareFromName("b1"), dest: squareFromName("c3"), brush: "red" },
    ]);
    expect(c4?.comments.after).toBe("[%emt 0:00:03] [%foo bar] hello");
  });

  it("keeps malformed commands as text and warns", () => {
    const g = gameAt(out, 2);
    expect(find(g, "e2e4").comments.after).toBe("[%clk soon] [%eval abc] [%cal Zz9] text");
    expect(find(g, "e2e4").clock).toBeNull();
    const warnings = out.diagnostics.filter((d) => d.code === "invalid-command");
    expect(warnings).toHaveLength(3);
    expect(warnings.every((w) => w.gameIndex === 2 && w.severity === "warning")).toBe(true);
  });
});

describe("FEN, SetUp and variants", () => {
  const out = parsePgn(fixture("setup.pgn"));

  it("starts from the FEN position, including castling", () => {
    expect(uciLine(gameAt(out, 0))).toBe("e1g1 e8d7");
  });

  it("plays a Chess960 game from its Shredder-FEN", () => {
    expect(uciLine(gameAt(out, 1))).toBe("g2g3 c8b6");
  });

  it("rejects a bad FEN and an unsupported variant per game without hurting the rest", () => {
    expect(out.games).toHaveLength(5);
    const bad = out.games[2];
    expect(bad).toMatchObject({
      ok: false,
      error: { code: "invalid-fen", gameIndex: 2, line: 16, column: 1 },
    });
    expect(out.games[3]).toMatchObject({
      ok: false,
      error: { code: "unsupported-variant", gameIndex: 3 },
    });
    expect(uciLine(gameAt(out, 4))).toBe("c2c4");
  });

  it("warns about odd SetUp/FEN combinations and Chess960 without a FEN", () => {
    const o = parsePgn(
      '[SetUp "1"]\n\n1. e4 *\n\n[Event "b"]\n[Variant "Chess960"]\n\n1. e4 *\n\n[FEN "8/8/8/8/8/8/8/K6k w - - 0 1"]\n[SetUp "0"]\n\n1. Ka2 *',
    );
    expect(o.games.every((g) => g.ok)).toBe(true);
    expect(codes(o)).toEqual(["invalid-tag", "invalid-tag", "invalid-tag"]);
  });
});

describe("real-world breakage", () => {
  it("recovers: partial game plus an error diagnostic, then the next games parse", () => {
    const out = parsePgn(fixture("bad-san.pgn"));
    expect(out.games).toHaveLength(3);
    const first = gameAt(out, 0);
    expect(uciLine(first)).toBe("e2e4 e7e5 g1f3 b8c6 f1b5 a7a6");
    expect(first.result).toBe("1-0"); // the result after the bad move is still found
    expect(out.diagnostics[0]).toMatchObject({
      code: "illegal-move",
      severity: "error",
      gameIndex: 0,
      line: 4,
      column: 34,
    });
  });

  it("drops only a variation that contains a bad move", () => {
    const g = gameAt(parsePgn(fixture("bad-san.pgn")), 1);
    expect(uciLine(g)).toBe("e2e4 e7e5 g1f3");
    // the part of the variation before the bad move survives
    expect(find(g, "c7c5").children).toHaveLength(0);
  });

  it("parses a good game after bad ones", () => {
    const out = parsePgn(fixture("bad-san.pgn"));
    expect(uciLine(gameAt(out, 2))).toBe("e2e4 e7e5 d1h5 b8c6 f1c4 g8f6 h5f7");
  });

  it("strict mode turns a bad move into an error result for that game only", () => {
    const out = parsePgn(fixture("bad-san.pgn"), { onBadMove: "strict" });
    expect(out.games[0]).toMatchObject({
      ok: false,
      error: { code: "illegal-move", gameIndex: 0 },
    });
    expect(out.games[1]).toMatchObject({
      ok: false,
      error: { code: "illegal-move", gameIndex: 1 },
    });
    expect(out.games[2]?.ok).toBe(true);
  });

  it("classifies unparseable and ambiguous moves", () => {
    const out = parsePgn(
      "1. e4 xx *\n\n1. Nf3 Nf6 2. Nc3 d5 3. Nd4 d4 4. Nb5 e5 5. Nd2 Nc6 6. Nbd4 e4 7. Ne5 a5 8. Nde4 *\n\n1. e4 e5 2. Ng1 *\n\n1. Nf3 Nf6 2. Nc3 Nc6 3. Ne5 a6 4. Nd5 b6 5. Nde7 *",
    );
    expect(codes(out)).toContain("invalid-san");
    expect(codes(out)).toContain("illegal-move");
  });

  it("warns about a missing result and keeps the Result tag", () => {
    const out = parsePgn('[Result "0-1"]\n\n1. e4 e5');
    expect(gameAt(out, 0).result).toBe("0-1");
    expect(out.diagnostics).toMatchObject([{ code: "missing-result", severity: "warning" }]);
    expect(gameAt(parsePgn("1. e4 e5"), 0).result).toBe("*");
  });

  it("warns when the Result tag and the movetext disagree; movetext wins", () => {
    const out = parsePgn('[Result "1-0"]\n\n1. e4 e5 0-1');
    expect(gameAt(out, 0).result).toBe("0-1");
    expect(codes(out)).toEqual(["result-mismatch"]);
  });

  it("keeps an unterminated comment and says so", () => {
    const out = parsePgn(fixture("unterminated.pgn"));
    const g = gameAt(out, 0);
    expect(uciLine(g)).toBe("e2e4 e7e5 g1f3");
    expect(find(g, "g1f3").comments.after).toBe("this brace is never closed Nc6 3. Bb5");
    expect(out.diagnostics.map((d) => d.code)).toEqual(["unterminated-comment", "missing-result"]);
    expect(out.diagnostics[0]).toMatchObject({ line: 3, column: 17 });
  });

  it("handles a BOM and CRLF line endings", () => {
    const text = `﻿${fixture("roster.pgn").replaceAll("\n", "\r\n")}`;
    const out = parsePgn(text);
    expect(out.games.map((g) => g.ok)).toEqual([true, true]);
    expect(uciLine(gameAt(out, 0))).toBe("e2e4 e7e5 d1h5 b8c6 f1c4 g8f6 h5f7");
  });

  it("decodes UTF-8 and falls back to Windows-1252 for bytes", () => {
    const utf8 = new Uint8Array([...Buffer.from('[White "Müller"]\n\n1. e4 *', "utf8")]);
    expect(gameAt(parsePgn(utf8), 0).headers["White"]).toBe("Müller");
    const latin1 = Uint8Array.from(
      [...'[White "M']
        .map((c) => c.charCodeAt(0))
        .concat(
          [0xfc],
          [...'ller"]\n\n1. e4 *'].map((c) => c.charCodeAt(0)),
        ),
    );
    expect(gameAt(parsePgn(latin1), 0).headers["White"]).toBe("Müller");
    expect(decodePgn(latin1)).toContain("Müller");
  });

  it("copes with stray tokens, unmatched parentheses and variations before any move", () => {
    const out = parsePgn(
      "1. e4 ) e5 @@ (1... c5 2. Nf3 *\n\n(1. d4) 1. e4 $0 $300 e5!!! *\n\n{only a comment}",
    );
    expect(out.games).toHaveLength(2);
    expect(codes(out)).toEqual(
      expect.arrayContaining([
        "unbalanced-variation",
        "unexpected-token",
        "variation-without-move",
        "invalid-nag",
      ]),
    );
    expect(uciLine(gameAt(out, 0))).toBe("e2e4 e7e5");
  });

  it("starts a new game when a move follows a result with no tags in between", () => {
    const out = parsePgn("1. e4 e5 1-0 1. d4 d5 0-1");
    expect(out.games).toHaveLength(2);
    expect(gameAt(out, 1).result).toBe("0-1");
  });

  it("ignores nonsense input and an empty string", () => {
    expect(parsePgn("").games).toEqual([]);
    expect(parsePgn("   \n\n").games).toEqual([]);
    expect(parsePgn("{just} ;comments\n").games).toEqual([]);
  });

  it("limits variation nesting instead of overflowing the stack", () => {
    const deep = `1. e4 e5 ${"(1... c5 ".repeat(5000)} *`;
    const out = parsePgn(deep);
    expect(out.games[0]?.ok).toBe(true);
    expect(codes(out)).toContain("variation-too-deep");
    // within the limit, deep nesting is fine
    const ok = parsePgn(`1. e4 e5 ${"(1... c5 ".repeat(50)}${")".repeat(50)} *`);
    expect(ok.diagnostics).toEqual([]);
  });

  it("warns about a variation left open at the end", () => {
    expect(codes(parsePgn("1. e4 e5 (1... c5"))).toContain("unbalanced-variation");
  });

  it("warns about a result inside a variation and annotations before any move", () => {
    const out = parsePgn("! $1 + 1. e4 e5 (1... c5 1-0) *");
    expect(codes(out)).toEqual(
      expect.arrayContaining(["unexpected-token", "unbalanced-variation"]),
    );
  });
});

describe("PgnReader (the streaming seam)", () => {
  it("hands out games as soon as the next one starts, however the text is chunked", () => {
    const text = fixture("roster.pgn") + fixture("variations.pgn");
    const whole = parsePgn(text);
    const reader = new PgnReader();
    const seen: number[] = [];
    for (let i = 0; i < text.length; i += 37) {
      reader.feed(text.slice(i, i + 37));
      for (let g = reader.nextGame(); g !== null; g = reader.nextGame()) seen.push(g.index);
    }
    // the last game is only known to be finished once the input ends
    expect(seen).toEqual([0, 1]);
    reader.finish();
    for (let g = reader.nextGame(); g !== null; g = reader.nextGame()) seen.push(g.index);
    expect(seen).toEqual([0, 1, 2]);
    expect(whole.games).toHaveLength(3);
  });
});
