import { describe, expect, it } from "vitest";
import { LineSplitter } from "./transport.ts";

describe("LineSplitter", () => {
  it("splits complete lines of any terminator", () => {
    const s = new LineSplitter();
    expect(s.push("a\nb\r\nc\rd\n")).toEqual(["a", "b", "c", "d"]);
  });

  it("holds a partial line until it is finished", () => {
    const s = new LineSplitter();
    expect(s.push("info depth ")).toEqual([]);
    expect(s.push("5 pv e2e4\nbest")).toEqual(["info depth 5 pv e2e4"]);
    expect(s.push("move e2e4\n")).toEqual(["bestmove e2e4"]);
  });

  it("copes with a CRLF split across chunks and drops blank lines", () => {
    const s = new LineSplitter();
    expect(s.push("readyok\r")).toEqual(["readyok"]);
    expect(s.push("\n\n\nuciok\n")).toEqual(["uciok"]);
  });

  it("flushes an unterminated tail once", () => {
    const s = new LineSplitter();
    s.push("bye");
    expect(s.flush()).toEqual(["bye"]);
    expect(s.flush()).toEqual([]);
  });
});
