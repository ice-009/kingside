import { describe, expect, it } from "vitest";
import { squareFromName } from "../square.ts";
import {
  formatClock,
  formatCommands,
  formatEval,
  formatShapes,
  parseClock,
  parseCommentCommands,
  parseEval,
  parseShapes,
} from "./commands.ts";

const sq = (name: string) => squareFromName(name) as number;

describe("clock", () => {
  it.each([
    ["0:03:21", 201],
    ["1:00:00", 3600],
    ["0:09:58.7", 598.7],
    ["0:00:00.25", 0.25],
    ["3:21", 201],
    ["10:00:00.005", 36000.005],
  ])("parses %s", (text, seconds) => expect(parseClock(text)).toBe(seconds));

  it.each(["", "soon", "1", "0:3:", "1:2:3:4", "0:00:00.", "-0:01:00"])("rejects %j", (text) =>
    expect(parseClock(text)).toBeNull(),
  );

  it.each([
    [201, "0:03:21"],
    [598.7, "0:09:58.7"],
    [0, "0:00:00"],
    [36000.005, "10:00:00.005"],
    [-5, "0:00:00"],
  ])("formats %d as %s", (seconds, text) => expect(formatClock(seconds)).toBe(text));
});

describe("eval", () => {
  it.each([
    ["0.35", { cp: 35 }],
    ["-1.5", { cp: -150 }],
    ["+0.00", { cp: 0 }],
    [".5", { cp: 50 }],
    ["0.35,20", { cp: 35 }],
    ["#3", { mate: 3 }],
    ["#-2,40", { mate: -2 }],
  ])("parses %s", (text, expected) => expect(parseEval(text)).toEqual(expected));

  it.each(["", "abc", "#", "1.2.3", "0.3,x", "0.3,1,2", "#1.5"])("rejects %j", (text) =>
    expect(parseEval(text)).toBeNull(),
  );

  it("formats centipawns and mates", () => {
    expect(formatEval({ cp: 35 })).toBe("0.35");
    expect(formatEval({ cp: -150 })).toBe("-1.50");
    expect(formatEval({ mate: -3 })).toBe("#-3");
  });
});

describe("shapes", () => {
  it("parses arrows and squares with all four brushes", () => {
    expect(parseShapes("Ge2e4, Rb1c3,Ya1h8 Ba2a3", "arrows")).toEqual([
      { orig: sq("e2"), dest: sq("e4"), brush: "green" },
      { orig: sq("b1"), dest: sq("c3"), brush: "red" },
      { orig: sq("a1"), dest: sq("h8"), brush: "yellow" },
      { orig: sq("a2"), dest: sq("a3"), brush: "blue" },
    ]);
    expect(parseShapes("Gd5,ra1", "squares")).toEqual([
      { orig: sq("d5"), dest: null, brush: "green" },
      { orig: sq("a1"), dest: null, brush: "red" },
    ]);
  });

  it("treats an arrow to its own square as a circle", () => {
    expect(parseShapes("Ge4e4", "arrows")).toEqual([
      { orig: sq("e4"), dest: null, brush: "green" },
    ]);
  });

  it.each([
    ["", "arrows"],
    ["Ze2e4", "arrows"],
    ["Ge2", "arrows"],
    ["Ge2e4", "squares"],
    ["Gi2", "squares"],
    ["Ge2e4,junk", "arrows"],
  ] as const)("rejects %j as %s", (text, kind) => expect(parseShapes(text, kind)).toBeNull());

  it("formats arrows before squares, grouped", () => {
    const shapes = [
      { orig: sq("d4"), dest: null, brush: "red" },
      { orig: sq("e2"), dest: sq("e4"), brush: "green" },
      { orig: sq("d5"), dest: null, brush: "blue" },
    ] as const;
    expect(formatShapes(shapes)).toBe("[%cal Ge2e4] [%csl Rd4,Bd5]");
    expect(formatShapes([])).toBe("");
  });
});

describe("parseCommentCommands", () => {
  it("strips known commands and keeps the free text", () => {
    const r = parseCommentCommands("[%eval 0.35] [%clk 0:03:21] Good move [%emt 0:00:05] indeed");
    expect(r).toMatchObject({ text: "Good move indeed", clock: 201, emt: 5, eval: { cp: 35 } });
    expect(r.issues).toEqual([]);
  });

  it("keeps unknown commands and unterminated brackets verbatim, in place", () => {
    expect(parseCommentCommands("a [%foo bar] b [%clk 0:00:01] c").text).toBe("a [%foo bar] b c");
    expect(parseCommentCommands("a [%clk 0:00:01").text).toBe("a [%clk 0:00:01");
  });

  it("retains malformed commands as text and reports them", () => {
    const r = parseCommentCommands("[%clk soon] [%eval x] [%cal Zz] [%csl Gd9] ok");
    expect(r.clock).toBeNull();
    expect(r.eval).toBeNull();
    expect(r.shapes).toEqual([]);
    expect(r.issues.map((i) => i.raw)).toEqual([
      "[%clk soon]",
      "[%eval x]",
      "[%cal Zz]",
      "[%csl Gd9]",
    ]);
    expect(r.text).toBe("[%clk soon] [%eval x] [%cal Zz] [%csl Gd9] ok");
  });

  it("keeps emt in the text on request", () => {
    expect(parseCommentCommands("[%emt 0:00:03]", { keepEmt: true })).toMatchObject({
      emt: 3,
      text: "[%emt 0:00:03]",
    });
  });

  it("gathers shapes from several commands; the last clock wins", () => {
    const r = parseCommentCommands("[%csl Rd4][%cal Ge2e4] [%clk 0:00:09] [%clk 0:00:08]");
    expect(r.shapes).toHaveLength(2);
    expect(r.clock).toBe(8);
    expect(r.text).toBe("");
  });
});

describe("formatCommands", () => {
  it("writes the canonical order and round-trips through the parser", () => {
    const values = {
      clock: 598.7,
      eval: { mate: 3 },
      emt: 3,
      shapes: [
        { orig: sq("d4"), dest: null, brush: "red" },
        { orig: sq("e2"), dest: sq("e4"), brush: "green" },
      ],
    } as const;
    const text = formatCommands(values);
    expect(text).toBe("[%eval #3] [%clk 0:09:58.7] [%emt 0:00:03] [%cal Ge2e4] [%csl Rd4]");
    const back = parseCommentCommands(text);
    expect(back.clock).toBe(598.7);
    expect(back.eval).toEqual({ mate: 3 });
    expect(back.emt).toBe(3);
    expect(back.text).toBe("");
    expect(
      formatCommands({ clock: back.clock, eval: back.eval, emt: back.emt, shapes: back.shapes }),
    ).toBe(text);
    expect(formatCommands({})).toBe("");
  });
});
