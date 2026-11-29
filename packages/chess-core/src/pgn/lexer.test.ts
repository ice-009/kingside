import { describe, expect, it } from "vitest";
import { PgnLexer, type PgnToken } from "./lexer.ts";

function lexChunks(chunks: readonly string[]): PgnToken[] {
  const lexer = new PgnLexer();
  const out: PgnToken[] = [];
  const drain = () => {
    for (let t = lexer.next(); t !== null; t = lexer.next()) out.push(t);
  };
  for (const c of chunks) {
    lexer.feed(c);
    drain();
  }
  lexer.end();
  drain();
  expect(lexer.done).toBe(true);
  return out;
}
const lex = (text: string) => lexChunks([text]);
const kinds = (text: string) => lex(text).map((t) => t.kind);

describe("PgnLexer", () => {
  it("reads tags with escapes, extra spaces and several per line", () => {
    const [a, b] = lex('[Event "a \\"q\\" \\\\ b"] [ Site\t"x" ]');
    expect(a).toMatchObject({
      kind: "tag",
      name: "Event",
      value: 'a "q" \\ b',
      line: 1,
      column: 1,
    });
    expect(b).toMatchObject({ kind: "tag", name: "Site", value: "x" });
  });

  it("keeps an unknown backslash escape as written", () => {
    expect(lex('[Event "a\\nb"]')[0]).toMatchObject({ value: "a\\nb" });
  });

  it("turns malformed tags into junk and resyncs", () => {
    expect(kinds('[Event "no end\ne4')).toEqual(["junk", "move"]);
    expect(kinds("[Event]")).toEqual(["junk"]);
    expect(kinds("[ ]")).toEqual(["junk"]);
    expect(kinds('[Event "x" y] e4')).toEqual(["junk", "move"]);
    expect(kinds('[Event "x')).toEqual(["junk"]);
    expect(kinds("[Event")).toEqual(["junk"]);
    expect(kinds('[Event "x\\')).toEqual(["junk"]);
    expect(kinds('[Event "x" ')).toEqual(["junk"]);
    expect(kinds("[Event ")).toEqual(["junk"]);
    expect(kinds("[%clk 1]")).toEqual(["junk"]);
  });

  it("classifies movetext tokens", () => {
    const text = "1. e4 e5 2... Nf3! $14 (O-O) {c} ;d\n 1/2-1/2 0-1 1-0 * ½-½ ?? }";
    expect(kinds(text)).toEqual([
      "moveNumber",
      "move",
      "move",
      "moveNumber",
      "move",
      "suffix",
      "nag",
      "open",
      "move",
      "close",
      "comment",
      "comment",
      "result",
      "result",
      "result",
      "result",
      "result",
      "suffix",
      "junk",
    ]);
  });

  it("does not confuse 0-0 or 1.e4 with results or numbers", () => {
    expect(lex("0-0 1.e4").map((t) => (t.kind === "move" ? t.text : t.kind))).toEqual([
      "0-0",
      "moveNumber",
      "e4",
    ]);
  });

  it("tracks line and column across CRLF and a BOM", () => {
    const [, b] = lex("﻿e4\r\n  e5");
    expect(b).toMatchObject({ kind: "move", text: "e5", line: 2, column: 3 });
  });

  it("skips % escape lines and <reserved> text", () => {
    expect(kinds("% a note\ne4\n%tail")).toEqual(["move"]);
    expect(kinds("a<b c>d")).toEqual(["move", "junk", "move"]);
    expect(kinds("<never closed\ne4")).toEqual(["junk", "move", "move", "move"]);
  });

  it("flags an unterminated comment and keeps its text", () => {
    expect(lex("e4 {open Nf3")[1]).toMatchObject({
      kind: "comment",
      unterminated: true,
      text: "open Nf3",
    });
    expect(lex("; to the end")[0]).toMatchObject({ kind: "comment", text: "to the end" });
  });

  it("ends a comment whose brace was forgotten at the next tag line", () => {
    const tokens = lex('e4 {oops\nNf3\n[Event "next"]\ne5 }');
    expect(tokens.map((t) => t.kind)).toEqual(["move", "comment", "tag", "move", "junk"]);
    expect(tokens[1]).toMatchObject({ text: "oops\nNf3", unterminated: true });
    // a "[" line that is not a tag pair does not end it
    expect(lex("{a\n[%clk 1]\nb}")[0]).toMatchObject({ unterminated: false });
  });

  it("bad NAGs become junk", () => {
    expect(kinds("$ $99999 $7")).toEqual(["junk", "junk", "nag"]);
  });

  it("gives the same tokens however the input is chunked", () => {
    const text =
      '﻿[Event "x \\"y\\""]\r\n\r\n1. e4 {a [%clk 0:00:01] b} e5 $3 (1... c5!? ; z\n2. Nf3) 1/2-1/2\n% esc\n<r>\n{x\n[Event "y"]';
    const whole = lex(text);
    for (const size of [1, 2, 3, 5, 7, 16]) {
      const chunks: string[] = [];
      for (let i = 0; i < text.length; i += size) chunks.push(text.slice(i, i + size));
      expect(lexChunks(chunks), `chunk size ${size}`).toEqual(whole);
    }
  });

  it("waits for more input instead of splitting a token at the chunk edge", () => {
    const lexer = new PgnLexer();
    lexer.feed("Nf");
    expect(lexer.next()).toBeNull();
    lexer.feed("3 {note");
    expect(lexer.next()).toMatchObject({ kind: "move", text: "Nf3" });
    expect(lexer.next()).toBeNull();
    lexer.feed(" end}");
    expect(lexer.next()).toMatchObject({ kind: "comment", text: "note end" });
  });
});
