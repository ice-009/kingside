import { describe, expect, it } from "vitest";
import { toFen } from "../fen.ts";
import { moveToUci } from "../move.ts";
import {
  addMove,
  addNag,
  deleteVariation,
  makeMainline,
  promoteVariation,
  removeNag,
  setClock,
  setComment,
  setEval,
  setHeader,
  setResult,
  setShapes,
  toggleNag,
  truncateAfter,
} from "./edit.ts";
import { sampleGame, uci, unwrap } from "./fixtures.ts";
import {
  chainAt,
  createGame,
  isMainline,
  lastId,
  mainline,
  mainlineEnd,
  nodeAt,
  nodeCount,
  parentOf,
  parentPath,
  pathTo,
  plyOf,
  siblings,
  walk,
} from "./nav.ts";
import type { Game, Node } from "./types.ts";

const ucis = (game: Game) =>
  [...mainline(game)].slice(1).map((v) => moveToUci(v.node.move as NonNullable<Node["move"]>));

describe("navigation", () => {
  const s = sampleGame();

  it("iterates the mainline", () => {
    expect(ucis(s.game)).toEqual(["e2e4", "e7e5", "g1f3", "b8c6"]);
    expect(mainlineEnd(s.game)).toBe(s.nc6);
    expect(nodeCount(s.game)).toBe(1 + 4 + 2 + 2);
  });

  it("finds paths, parents and siblings", () => {
    expect(plyOf(s.nc6)).toBe(4);
    expect(parentPath(s.nc6)).toBe(s.nf3);
    expect(parentPath(s.e4)).toBe("");
    expect(lastId(s.e4)).toBe(s.e4);
    expect(lastId("")).toBeNull();
    expect(parentOf(s.game, s.nf3)?.id).toBe(lastId(s.e5));
    expect(parentOf(s.game, "")).toBeUndefined();
    expect(siblings(s.game, s.d4).map((n) => n.id)).toEqual([lastId(s.nf3), lastId(s.bc4)]);
    expect(siblings(s.game, "")).toEqual([]);
    expect(pathTo(s.game, lastId(s.exd4) as string)).toBe(s.exd4);
    expect(pathTo(s.game, "zzz")).toBeUndefined();
    expect(nodeAt(s.game, "nope")).toBeUndefined();
    expect(chainAt(s.game, "nope")).toBeNull();
    expect(chainAt(s.game, s.nf3)?.length).toBe(4);
  });

  it("knows what is mainline", () => {
    expect(isMainline(s.game, s.nc6)).toBe(true);
    expect(isMainline(s.game, s.bc4)).toBe(false);
    expect(isMainline(s.game, "")).toBe(true);
  });

  it("walks depth first, mainline before variations", () => {
    const order = [...walk(s.game)].map((v) => v.path);
    expect(order[0]).toBe("");
    expect(order.indexOf(s.nc6)).toBeLessThan(order.indexOf(s.bc4));
    expect(order.indexOf(s.bc4)).toBeLessThan(order.indexOf(s.d4));
    expect(order).toHaveLength(9);
  });

  it("stores the position after each move", () => {
    expect(toFen(nodeAt(s.game, s.e4)?.position as never)).toContain("4P3");
    expect(nodeAt(s.game, s.e4)?.hash).toMatch(/^[0-9a-f]{16}$/);
  });
});

describe("addMove", () => {
  it("dedupes an existing move and returns the same game", () => {
    const s = sampleGame();
    const again = unwrap(addMove(s.game, s.e5, uci(s.game, s.e5, "g1f3")));
    expect(again.game).toBe(s.game);
    expect(again.path).toBe(s.nf3);
  });

  it("rejects illegal moves, bad paths and bad ids", () => {
    const g = createGame();
    const e4 = uci(g, "", "e2e4");
    const e5 = { ...e4, to: 28 + 8 };
    expect(addMove(g, "", e5)).toMatchObject({ ok: false, error: { code: "illegal-move" } });
    expect(addMove(g, "x", e4)).toMatchObject({ ok: false, error: { code: "invalid-path" } });
    expect(addMove(g, "", e4, "0")).toMatchObject({ ok: false, error: { code: "invalid-value" } });
    expect(addMove(g, "", e4, "A!")).toMatchObject({ ok: false, error: { code: "invalid-value" } });
    const one = unwrap(addMove(g, "", e4, "abc"));
    expect(one.path).toBe("abc");
    expect(one.game.nextId).toBeGreaterThan(Number.parseInt("abc", 36));
    const d4 = uci(g, "", "d2d4");
    expect(addMove(one.game, "", d4, "abc")).toMatchObject({
      ok: false,
      error: { code: "duplicate-id" },
    });
  });

  it("never reuses ids, even after deletes", () => {
    const s = sampleGame();
    const del = unwrap(deleteVariation(s.game, s.d4));
    const added = unwrap(addMove(del.game, s.e5, uci(del.game, s.e5, "d2d4")));
    expect(added.path).not.toBe(s.d4);
  });

  it("keeps old trees valid and shares untouched subtrees", () => {
    const s = sampleGame();
    const before = JSON.stringify(s.game.root.children);
    const next = unwrap(addMove(s.game, s.nc6, uci(s.game, s.nc6, "f1b5"))).game;
    expect(JSON.stringify(s.game.root.children)).toBe(before);
    expect(nodeAt(s.game, s.nc6)?.children).toHaveLength(0);
    expect(nodeAt(next, s.nc6)?.children).toHaveLength(1);
    // Branches off the edited spine are the same objects.
    expect(nodeAt(next, s.bc4)).toBe(nodeAt(s.game, s.bc4));
    expect(nodeAt(next, s.d4)).toBe(nodeAt(s.game, s.d4));
    // The spine itself was copied.
    expect(nodeAt(next, s.e4)).not.toBe(nodeAt(s.game, s.e4));
    expect(next.root).not.toBe(s.game.root);
  });
});

describe("structure edits", () => {
  it("deletes a variation and everything under it", () => {
    const s = sampleGame();
    const r = unwrap(deleteVariation(s.game, s.bc4));
    expect(r.path).toBe(s.e5);
    expect(nodeAt(r.game, s.bc4)).toBeUndefined();
    expect(nodeAt(r.game, s.nf6)).toBeUndefined();
    expect(nodeAt(r.game, s.d4)).toBe(nodeAt(s.game, s.d4));
    expect(nodeCount(r.game)).toBe(nodeCount(s.game) - 2);
  });

  it("deleting the mainline move promotes the next variation", () => {
    const s = sampleGame();
    const r = unwrap(deleteVariation(s.game, s.nf3));
    expect(ucis(r.game).slice(0, 3)).toEqual(["e2e4", "e7e5", "f1c4"]);
  });

  it("rejects deleting the root or a missing node", () => {
    const g = sampleGame().game;
    expect(deleteVariation(g, "")).toMatchObject({
      ok: false,
      error: { code: "root-not-allowed" },
    });
    expect(deleteVariation(g, "q")).toMatchObject({ ok: false, error: { code: "invalid-path" } });
  });

  it("promotes one step and keeps paths valid", () => {
    const s = sampleGame();
    const r = unwrap(promoteVariation(s.game, s.d4));
    expect(r.path).toBe(s.d4);
    expect(parentOf(r.game, s.d4)?.children.map((c) => c.id)).toEqual(
      [lastId(s.nf3), lastId(s.d4), lastId(s.bc4)].filter(Boolean),
    );
    expect(nodeAt(r.game, s.d4)).toBe(nodeAt(s.game, s.d4));
    expect(isMainline(r.game, s.d4)).toBe(false);
    const again = unwrap(promoteVariation(r.game, s.d4));
    const twice = unwrap(promoteVariation(again.game, s.d4));
    expect(isMainline(twice.game, s.d4)).toBe(true);
    expect(unwrap(promoteVariation(twice.game, s.d4)).game).toBe(twice.game);
    expect(promoteVariation(s.game, "")).toMatchObject({ ok: false });
    expect(promoteVariation(s.game, "q")).toMatchObject({ ok: false });
  });

  it("makes a deep line the mainline", () => {
    const s = sampleGame();
    const r = unwrap(makeMainline(s.game, s.nf6));
    expect(ucis(r.game)).toEqual(["e2e4", "e7e5", "f1c4", "g8f6"]);
    expect(nodeCount(r.game)).toBe(nodeCount(s.game));
    expect(nodeAt(r.game, s.nf6)).toBe(nodeAt(s.game, s.nf6));
    expect(unwrap(makeMainline(r.game, s.nf6)).game).toBe(r.game);
    expect(unwrap(makeMainline(s.game, s.nc6)).game).toBe(s.game);
    expect(makeMainline(s.game, "q")).toMatchObject({ ok: false });
  });

  it("truncates after a node", () => {
    const s = sampleGame();
    const r = unwrap(truncateAfter(s.game, s.e4));
    expect(nodeAt(r.game, s.e4)?.children).toHaveLength(0);
    expect(unwrap(truncateAfter(r.game, s.e4)).game).toBe(r.game);
    expect(truncateAfter(s.game, "q")).toMatchObject({ ok: false });
  });
});

describe("annotations", () => {
  const s = sampleGame();

  it("sets and clears comments, no-op when equal", () => {
    const a = unwrap(setComment(s.game, s.e4, "after", "best by test"));
    expect(nodeAt(a.game, s.e4)?.comments).toEqual({ before: "", after: "best by test" });
    expect(unwrap(setComment(a.game, s.e4, "after", "best by test")).game).toBe(a.game);
    const b = unwrap(setComment(a.game, s.e4, "before", "hi"));
    const cleared = unwrap(
      setComment(unwrap(setComment(b.game, s.e4, "before", "")).game, s.e4, "after", ""),
    );
    expect(nodeAt(cleared.game, s.e4)?.comments).toBe(nodeAt(s.game, s.e4)?.comments);
    expect(setComment(s.game, "q", "after", "x")).toMatchObject({ ok: false });
    // root comment (game intro) is allowed
    expect(setComment(s.game, "", "after", "intro")).toMatchObject({ ok: true });
  });

  it("keeps NAGs sorted and unique", () => {
    let g = unwrap(addNag(s.game, s.e4, 3)).game;
    g = unwrap(addNag(g, s.e4, 1)).game;
    expect(nodeAt(g, s.e4)?.nags).toEqual([1, 3]);
    expect(unwrap(addNag(g, s.e4, 1)).game).toBe(g);
    expect(unwrap(removeNag(g, s.e4, 9)).game).toBe(g);
    expect(nodeAt(unwrap(removeNag(g, s.e4, 1)).game, s.e4)?.nags).toEqual([3]);
    expect(nodeAt(unwrap(toggleNag(g, s.e4, 1)).game, s.e4)?.nags).toEqual([3]);
    expect(nodeAt(unwrap(toggleNag(g, s.e4, 2)).game, s.e4)?.nags).toEqual([1, 2, 3]);
    expect(addNag(g, s.e4, 0)).toMatchObject({ ok: false, error: { code: "invalid-value" } });
    expect(addNag(g, s.e4, 256)).toMatchObject({ ok: false });
    expect(addNag(g, "q", 1)).toMatchObject({ ok: false });
    expect(toggleNag(g, "q", 1)).toMatchObject({ ok: false });
  });

  it("sets shapes, validating squares and brushes", () => {
    const shapes = [
      { orig: 12, dest: 28, brush: "green" as const },
      { orig: 4, dest: null, brush: "red" as const },
    ];
    const a = unwrap(setShapes(s.game, s.e4, shapes));
    expect(nodeAt(a.game, s.e4)?.shapes).toEqual(shapes);
    expect(unwrap(setShapes(a.game, s.e4, [...shapes])).game).toBe(a.game);
    expect(unwrap(setShapes(a.game, s.e4, [])).game).not.toBe(a.game);
    expect(setShapes(s.game, s.e4, [{ orig: 64, dest: null, brush: "red" }])).toMatchObject({
      ok: false,
    });
    expect(setShapes(s.game, s.e4, [{ orig: 1, dest: 99, brush: "red" }])).toMatchObject({
      ok: false,
    });
    expect(
      setShapes(s.game, s.e4, [{ orig: 1, dest: null, brush: "pink" as never }]),
    ).toMatchObject({ ok: false });
  });

  it("sets clock and eval", () => {
    const a = unwrap(setClock(s.game, s.e4, 299.5));
    expect(nodeAt(a.game, s.e4)?.clock).toBe(299.5);
    expect(unwrap(setClock(a.game, s.e4, 299.5)).game).toBe(a.game);
    expect(nodeAt(unwrap(setClock(a.game, s.e4, null)).game, s.e4)?.clock).toBeNull();
    expect(setClock(a.game, s.e4, -1)).toMatchObject({ ok: false });
    expect(setClock(a.game, s.e4, Number.NaN)).toMatchObject({ ok: false });
    const e = unwrap(setEval(s.game, s.e4, { cp: 35 }));
    expect(nodeAt(e.game, s.e4)?.eval).toEqual({ cp: 35 });
    expect(unwrap(setEval(e.game, s.e4, { cp: 35 })).game).toBe(e.game);
    const m = unwrap(setEval(e.game, s.e4, { mate: -3 }));
    expect(unwrap(setEval(m.game, s.e4, { mate: -3 })).game).toBe(m.game);
    expect(unwrap(setEval(m.game, s.e4, null)).game.root).not.toBe(m.game.root);
    expect(unwrap(setEval(s.game, s.e4, null)).game).toBe(s.game);
    expect(setEval(s.game, s.e4, { cp: 1.5 })).toMatchObject({ ok: false });
  });

  it("annotation edits copy only the spine", () => {
    const a = unwrap(setComment(s.game, s.nf3, "after", "x")).game;
    expect(nodeAt(a, s.bc4)).toBe(nodeAt(s.game, s.bc4));
    expect(nodeAt(a, s.d4)).toBe(nodeAt(s.game, s.d4));
    expect(nodeAt(a, s.nc6)).toBe(nodeAt(s.game, s.nc6));
    expect(nodeAt(a, s.nf3)).not.toBe(nodeAt(s.game, s.nf3));
  });
});

describe("game-level fields", () => {
  it("sets headers and result", () => {
    const g = createGame();
    const h = unwrap(setHeader(g, "White", "Kasparov")).game;
    expect(h.headers).toEqual({ White: "Kasparov" });
    expect(unwrap(setHeader(h, "White", "Kasparov")).game).toBe(h);
    expect(unwrap(setHeader(h, "Black", null)).game).toBe(h);
    expect(unwrap(setHeader(h, "White", null)).game.headers).toEqual({});
    expect(setHeader(h, "", "x")).toMatchObject({ ok: false });
    const r = unwrap(setResult(h, "1-0")).game;
    expect(r.result).toBe("1-0");
    expect(unwrap(setResult(r, "1-0")).game).toBe(r);
    expect(r.root).toBe(g.root);
    expect(setResult(r, "2-0" as never)).toMatchObject({ ok: false });
  });
});
