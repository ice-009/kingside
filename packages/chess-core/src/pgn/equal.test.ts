import { describe, expect, it } from "vitest";
import { parseFen } from "../fen.ts";
import type { Position } from "../position.ts";
import { play, unwrap } from "../tree/fixtures.ts";
import {
  addNag,
  createGame,
  type Game,
  setClock,
  setComment,
  setEval,
  setHeader,
  setResult,
  setShapes,
} from "../tree/index.ts";
import { gameContentDiff } from "./equal.ts";

// A round-trip test is only as strong as its equality: these check that every kind of content
// difference is reported, and that every allowed spelling difference is not.
const base = play(createGame({ headers: { Event: "E" } }), "", "e2e4", "e7e5");
const g = base.game;
const e4 = base.path.split(".")[0] as string;
const fen = (text: string): Position => {
  const r = parseFen(text);
  if (!r.ok) throw new Error(r.error.message);
  return r.value;
};

describe("gameContentDiff", () => {
  it("is null for the same game", () => {
    expect(gameContentDiff(g, g)).toBeNull();
  });

  it.each<[string, Game, RegExp]>([
    ["move", play(createGame({ headers: { Event: "E" } }), "", "e2e4", "c7c5").game, /move/],
    ["line length", play(g, base.path, "g1f3").game, /continuations/],
    ["comment", unwrap(setComment(g, e4, "after", "x")).game, /comments/],
    ["comment slot", unwrap(setComment(g, e4, "before", "x")).game, /comments/],
    ["NAG", unwrap(addNag(g, e4, 1)).game, /NAGs/],
    ["clock", unwrap(setClock(g, e4, 3)).game, /clock/],
    ["eval", unwrap(setEval(g, e4, { mate: 2 })).game, /eval/],
    ["shapes", unwrap(setShapes(g, e4, [{ orig: 1, dest: null, brush: "red" }])).game, /shapes/],
    ["header", unwrap(setHeader(g, "Site", "Pune")).game, /headers/],
    ["result", unwrap(setResult(g, "1-0")).game, /result/],
    ["start", createGame({ position: fen("4k3/8/8/8/8/8/8/4K3 w - - 0 1") }), /start/],
  ])("reports a different %s", (_, other, message) => {
    expect(gameContentDiff(g, other)).toMatch(message);
    expect(gameContentDiff(other, g)).toMatch(message);
  });

  it("ignores spelling: whitespace, shape order, header order, placeholders, derived tags", () => {
    const shapes = [
      { orig: 1, dest: 9, brush: "red" as const },
      { orig: 2, dest: null, brush: "blue" as const },
    ];
    const a = unwrap(setShapes(unwrap(setComment(g, e4, "after", "a  b")).game, e4, shapes)).game;
    const b0 = unwrap(setComment(g, e4, "after", " a\nb ")).game;
    const b = unwrap(setShapes(b0, e4, [shapes[1], shapes[0]] as typeof shapes)).game;
    expect(gameContentDiff(a, b)).toBeNull();
    const tagged = { ...g, headers: { Site: "?", Result: "0-1", SetUp: "0", Event: "E" } };
    expect(gameContentDiff(g, tagged)).toBeNull();
    // The root's two comment slots are one slot in PGN.
    const r1 = unwrap(setComment(g, "", "before", "intro")).game;
    const r2 = unwrap(setComment(g, "", "after", "intro")).game;
    expect(gameContentDiff(r1, r2)).toBeNull();
  });

  it("treats Variant Chess960 as implied by castling rights only Chess960 has", () => {
    const position = fen("bqnb1rkr/pp3ppp/3ppn2/2p5/5P2/P2P4/NPP1P1PP/BQ1BNRKR w HFhf - 2 9");
    const tagged = createGame({ position, headers: { Variant: "Chess960" } });
    expect(gameContentDiff(createGame({ position }), tagged)).toBeNull();
    expect(gameContentDiff(createGame(), createGame({ headers: { Variant: "Chess960" } }))).toMatch(
      /headers/,
    );
  });
});
