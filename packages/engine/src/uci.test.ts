import { legalMoves, moveToUci, startingPosition } from "@kingside/chess-core";
import { describe, expect, it } from "vitest";
import { EngineError } from "./errors.ts";
import { LINES, STOCKFISH_HANDSHAKE } from "./fixtures/stockfish-output.ts";
import {
  goCommand,
  parseInfo,
  parseLine,
  positionCommand,
  setOptionCommand,
  toAnalysisInfo,
} from "./uci.ts";

function infoOf(line: string) {
  const message = parseLine(line);
  if (message.type !== "info") throw new Error(`expected info, got ${message.type}`);
  return message.info;
}

describe("parseLine: info", () => {
  it("reads a full cp line", () => {
    expect(infoOf(LINES.cp)).toEqual({
      depth: 20,
      seldepth: 28,
      multipv: 1,
      score: { kind: "cp", value: 33 },
      nodes: 1524376,
      nps: 1301261,
      hashfull: 441,
      tbhits: 0,
      time: 1171,
      pv: ["e2e4", "e7e5", "g1f3", "b8c6", "f1b5", "g8f6", "e1g1", "f6e4"],
    });
  });

  it.each([
    ["negative cp", LINES.negativeCp, { kind: "cp", value: -127 }],
    ["mate for us", LINES.mate, { kind: "mate", value: 3 }],
    ["mate against us", LINES.matedIn, { kind: "mate", value: -2 }],
    ["lowerbound", LINES.lowerbound, { kind: "cp", value: 52, bound: "lower" }],
    ["upperbound", LINES.upperbound, { kind: "cp", value: -8, bound: "upper" }],
  ])("scores: %s", (_name, line, score) => {
    expect(infoOf(line).score).toEqual(score);
  });

  it("keeps fields that follow a bound keyword", () => {
    const info = infoOf(LINES.lowerbound);
    expect(info.nodes).toBe(987654);
    expect(info.pv).toEqual(["e2e4"]);
  });

  it("reads wdl", () => {
    expect(infoOf(LINES.wdl).wdl).toEqual({ win: 120, draw: 780, loss: 100 });
  });

  it("reads currmove progress lines", () => {
    expect(infoOf(LINES.currmove)).toEqual({
      depth: 12,
      currmove: "g1f3",
      currmovenumber: 2,
    });
  });

  it("keeps the whole free text of info string, including keyword-like words", () => {
    expect(infoOf(LINES.string).string).toBe(
      "NNUE evaluation using nn-1111cefa1111.nnue (6MiB, (22528, 128, 15, 32, 1))",
    );
    expect(infoOf("info string depth 5 pv e2e4").string).toBe("depth 5 pv e2e4");
    expect(infoOf("info string depth 5 pv e2e4").depth).toBeUndefined();
  });

  it("reads a promotion in the pv", () => {
    expect(infoOf(LINES.promotion).pv).toEqual(["e7e8q", "h8h7"]);
  });

  it("skips unknown tokens without losing later fields", () => {
    const info = infoOf("info depth 5 shiny 42 score cp 10 pv e2e4");
    expect(info).toEqual({ depth: 5, score: { kind: "cp", value: 10 }, pv: ["e2e4"] });
  });

  it("ignores a keyword with a malformed value and carries on", () => {
    const info = parseInfo(["depth", "abc", "nodes", "10", "score", "cp", "x", "pv", "e2e4"]);
    expect(info).toEqual({ nodes: 10, pv: ["e2e4"] });
  });

  it("stops a pv at the next keyword", () => {
    const info = parseInfo("depth 3 pv e2e4 e7e5 nodes 99".split(" "));
    expect(info.pv).toEqual(["e2e4", "e7e5"]);
    expect(info.nodes).toBe(99);
  });

  it("parses refutation and drops currline", () => {
    const info = parseInfo("refutation d1h5 g6h5 currline 1 e2e4 nodes 7".split(" "));
    expect(info.refutation).toEqual(["d1h5", "g6h5"]);
    expect(info.nodes).toBe(7);
  });

  it("handles a bare info and an incomplete wdl", () => {
    expect(infoOf("info")).toEqual({});
    expect(infoOf("info wdl 1 2")).toEqual({});
    expect(infoOf("info currmove")).toEqual({});
  });
});

describe("toAnalysisInfo", () => {
  it("defaults multipv to 1 and keeps optional stats", () => {
    const info = toAnalysisInfo(infoOf(LINES.cp));
    expect(info).toMatchObject({
      depth: 20,
      multipv: 1,
      nodes: 1524376,
      time: 1171,
      hashfull: 441,
    });
    expect(info?.tbhits).toBe(0);
  });

  it("carries wdl", () => {
    expect(toAnalysisInfo(infoOf(LINES.wdl))?.wdl?.draw).toBe(780);
  });

  it.each([
    ["currmove", LINES.currmove],
    ["string", LINES.string],
    ["mate 0 without pv", LINES.noPv],
  ])("returns null for a progress line: %s", (_n, line) => {
    expect(toAnalysisInfo(infoOf(line))).toBeNull();
  });

  it("returns null for an empty pv or missing score", () => {
    expect(toAnalysisInfo({ depth: 1, score: { kind: "cp", value: 1 }, pv: [] })).toBeNull();
    expect(toAnalysisInfo({ depth: 1, pv: ["e2e4"] })).toBeNull();
  });
});

describe("parseLine: other messages", () => {
  it.each([
    [LINES.bestmove, { type: "bestmove", move: "e2e4", ponder: "e7e5" }],
    [LINES.bestmoveNoPonder, { type: "bestmove", move: "g1f3", ponder: null }],
    [LINES.bestmoveNone, { type: "bestmove", move: null, ponder: null }],
    [LINES.bestmoveZero, { type: "bestmove", move: null, ponder: null }],
    ["bestmove e2e4 ponder (none)", { type: "bestmove", move: "e2e4", ponder: null }],
    ["uciok", { type: "uciok" }],
    ["readyok", { type: "readyok" }],
    ["  readyok  ", { type: "readyok" }],
    ["id name Stockfish 17", { type: "id", field: "name", value: "Stockfish 17" }],
    ["id author A B", { type: "id", field: "author", value: "A B" }],
  ])("%s", (line, expected) => {
    expect(parseLine(line)).toEqual(expected);
  });

  it.each([
    "",
    "bestmove",
    "id version 3",
    "option name Broken type spin",
    "option name type check default true",
    "option name X type weird default 1",
    "Stockfish 17 by the Stockfish developers",
    "info",
  ])("never throws; odd line %j", (line) => {
    expect(() => parseLine(line)).not.toThrow();
  });

  it("marks garbage as unknown, keeping the text", () => {
    expect(parseLine("  hello world ")).toEqual({ type: "unknown", line: "hello world" });
    expect(parseLine("option name Broken type spin")).toEqual({
      type: "unknown",
      line: "option name Broken type spin",
    });
  });
});

describe("parseLine: option (real Stockfish handshake)", () => {
  const specs = STOCKFISH_HANDSHAKE.map(parseLine).flatMap((m) =>
    m.type === "option" ? [m.spec] : [],
  );
  const byName = (name: string) => specs.find((s) => s.name === name);

  it("parses every option line of the handshake", () => {
    expect(specs).toHaveLength(STOCKFISH_HANDSHAKE.filter((l) => l.startsWith("option")).length);
  });

  it.each([
    ["Threads", { type: "spin", name: "Threads", default: 1, min: 1, max: 1024 }],
    ["Hash", { type: "spin", name: "Hash", default: 16, min: 1, max: 33554432 }],
    ["Clear Hash", { type: "button", name: "Clear Hash" }],
    ["Ponder", { type: "check", name: "Ponder", default: false }],
    ["Syzygy50MoveRule", { type: "check", name: "Syzygy50MoveRule", default: true }],
    ["SyzygyPath", { type: "string", name: "SyzygyPath", default: "" }],
    ["EvalFile", { type: "string", name: "EvalFile", default: "nn-1111cefa1111.nnue" }],
    ["Debug Log File", { type: "string", name: "Debug Log File", default: "" }],
  ])("%s", (name, expected) => {
    expect(byName(name)).toEqual(expected);
  });

  it("parses a combo with its choices", () => {
    expect(
      parseLine("option name Style type combo default Normal var Solid var Normal var Risky"),
    ).toEqual({
      type: "option",
      spec: {
        type: "combo",
        name: "Style",
        default: "Normal",
        choices: ["Solid", "Normal", "Risky"],
      },
    });
  });
});

describe("commands", () => {
  it("builds setoption with and without a value", () => {
    expect(setOptionCommand("Hash", 64)).toBe("setoption name Hash value 64");
    expect(setOptionCommand("UCI_Chess960", true)).toBe("setoption name UCI_Chess960 value true");
    expect(setOptionCommand("UCI_Chess960", false)).toBe("setoption name UCI_Chess960 value false");
    expect(setOptionCommand("Clear Hash")).toBe("setoption name Clear Hash");
  });

  it("refuses line breaks that would smuggle in a second command", () => {
    expect(() => setOptionCommand("SyzygyPath", "/x\nquit")).toThrow(EngineError);
    expect(() => setOptionCommand("a\rb", 1)).toThrow(/line break/);
    expect(() => setOptionCommand("  ", 1)).toThrow(/empty/);
    expect(() => positionCommand("8/8/8/8/8/8/8/8 w - - 0 1\nquit")).toThrow(EngineError);
  });

  it("builds position commands", () => {
    expect(positionCommand("FEN")).toBe("position fen FEN");
    expect(positionCommand("FEN", ["e2e4", "e7e5"])).toBe("position fen FEN moves e2e4 e7e5");
  });

  it.each([
    [{}, "go infinite"],
    [{ depth: 12 }, "go depth 12"],
    [{ movetime: 500 }, "go movetime 500"],
    [{ nodes: 100000 }, "go nodes 100000"],
    [{ mate: 3 }, "go mate 3"],
    [{ depth: 20, movetime: 1000, nodes: 5 }, "go depth 20 movetime 1000 nodes 5"],
  ])("go %j", (limits, expected) => {
    expect(goCommand(limits)).toBe(expected);
  });

  it("rejects non-positive or fractional limits", () => {
    expect(() => goCommand({ depth: 0 })).toThrow(/positive integer/);
    expect(() => goCommand({ movetime: -5 })).toThrow(EngineError);
    expect(() => goCommand({ nodes: 1.5 })).toThrow(EngineError);
  });

  it("writes searchmoves before the limits", () => {
    const moves = legalMoves(startingPosition()).filter((m) =>
      ["e2e4", "d2d4"].includes(moveToUci(m)),
    );
    const text = goCommand({ depth: 8 }, moves);
    expect(text).toMatch(/^go searchmoves (e2e4 d2d4|d2d4 e2e4) depth 8$/);
  });
});
