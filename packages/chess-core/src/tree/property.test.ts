import { describe, expect, it } from "vitest";
import { movesEqual } from "../move.ts";
import { legalMoves, makeMove } from "../movegen.ts";
import { positionsEqual } from "../position.ts";
import { type EditResult, setComment } from "./edit.ts";
import { fromJSON, toJSON } from "./json.ts";
import { createGame, nodeAt, walk } from "./nav.ts";
import { applyOp, applyOps, type Op } from "./op.ts";
import type { Game, Node } from "./types.ts";

/** Small deterministic PRNG (mulberry32) so failures reproduce from the seed. */
function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (n: number) => Math.floor(next() * n);
  const pick = <T>(xs: readonly T[]): T => xs[int(xs.length)] as T;
  return { next, int, pick };
}

/** Picks a random valid-looking op for the current game (some may still be no-ops). */
function randomOp(game: Game, r: ReturnType<typeof rng>): Op {
  const visits = [...walk(game)];
  const v = r.pick(visits);
  const nonRoot = visits.filter((x) => x.path !== "");
  const w = nonRoot.length > 0 ? r.pick(nonRoot) : v;
  const roll = r.int(100);
  if (roll < 45 || nonRoot.length === 0) {
    const moves = legalMoves(v.node.position);
    if (moves.length === 0) return { type: "setClock", path: v.path, clock: 1 };
    return { type: "addMove", parent: v.path, move: r.pick(moves) };
  }
  if (roll < 53) return { type: "deleteVariation", path: w.path };
  if (roll < 61) return { type: "promoteVariation", path: w.path };
  if (roll < 67) return { type: "makeMainline", path: v.path };
  if (roll < 70) return { type: "truncateAfter", path: v.path };
  if (roll < 76)
    return {
      type: "setComment",
      path: v.path,
      slot: r.pick(["before", "after"] as const),
      text: r.pick(["", "a", "b c"]),
    };
  if (roll < 82) return { type: "addNag", path: v.path, nag: 1 + r.int(6) };
  if (roll < 86) return { type: "removeNag", path: v.path, nag: 1 + r.int(6) };
  if (roll < 90)
    return {
      type: "setShapes",
      path: v.path,
      shapes: r.int(2) ? [{ orig: r.int(64), dest: r.int(64), brush: "blue" }] : [],
    };
  if (roll < 94) return { type: "setClock", path: v.path, clock: r.int(2) ? r.int(600) : null };
  if (roll < 97)
    return { type: "setEval", path: v.path, eval: r.int(2) ? { cp: r.int(300) - 150 } : null };
  if (roll < 99)
    return { type: "setHeader", key: r.pick(["A", "B"]), value: r.int(2) ? "v" : null };
  return { type: "setResult", result: r.pick(["1-0", "0-1", "1/2-1/2", "*"] as const) };
}

function assertValid(game: Game) {
  const ids = new Set<string>();
  for (const { node, path } of walk(game)) {
    expect(ids.has(node.id), `duplicate id ${node.id}`).toBe(false);
    ids.add(node.id);
    expect(path === "" ? node.id === "0" : path.endsWith(node.id)).toBe(true);
    expect(Number.parseInt(node.id, 36)).toBeLessThan(game.nextId);
    expect([...node.nags]).toEqual([...new Set(node.nags)].sort((a, b) => a - b));
    for (const [i, c] of node.children.entries()) {
      const mv = c.move as NonNullable<Node["move"]>;
      // legal, and the stored position really is the result of that move
      const legal = legalMoves(node.position).find((m) => movesEqual(m, mv));
      expect(legal).toBeDefined();
      expect(positionsEqual(c.position, makeMove(node.position, mv))).toBe(true);
      // no two siblings with the same move
      for (const o of node.children.slice(i + 1))
        expect(movesEqual(mv, o.move as never)).toBe(false);
    }
  }
}

const SEEDS = Array.from({ length: 25 }, (_, i) => i + 1);

describe("random edit sequences", () => {
  it.each(SEEDS)(
    "seed %i: stay valid, old versions stay untouched, ops replay, JSON round-trips",
    (seed) => {
      const r = rng(seed);
      const start = createGame();
      let game = start;
      const log: Op[] = [];
      const history: { game: Game; json: string }[] = [];
      for (let step = 0; step < 60; step++) {
        const op = randomOp(game, r);
        const before = game;
        const res = applyOp(game, op);
        if (!res.ok) continue; // e.g. promote of a vanished path; ops stay valid-or-rejected
        // The op log records what was applied. addMove pins the id so replays agree.
        const recorded: Op =
          op.type === "addMove" && res.value.game !== before
            ? { ...op, id: res.value.path.split(".").at(-1) as string }
            : op;
        log.push(recorded);
        history.push({ game: before, json: JSON.stringify(toJSON(before)) });
        game = res.value.game;
        // untouched root => reference equal (no spurious copies)
        if (res.value.game === before) expect(res.value.game.root).toBe(before.root);
      }
      assertValid(game);

      // Persistence: every earlier version is still exactly what it was (nothing mutated).
      for (const h of history) expect(JSON.stringify(toJSON(h.game))).toBe(h.json);

      // Replaying the logged ops on a fresh game reproduces the final game.
      const replayed = applyOps(start, log);
      expect(replayed.ok && replayed.value).toEqual(game);

      // Serialisation round trip.
      const back = fromJSON(JSON.parse(JSON.stringify(toJSON(game))));
      expect(back.ok && back.value).toEqual(game);
    },
  );

  it("undo is just keeping the previous snapshot: apply then restore is identity", () => {
    const r = rng(99);
    let game = createGame();
    const stack: Game[] = [];
    for (let i = 0; i < 40; i++) {
      const res = applyOp(game, randomOp(game, r));
      if (!res.ok) continue;
      stack.push(game);
      game = res.value.game;
    }
    while (stack.length > 0) game = stack.pop() as Game;
    expect(game).toEqual(createGame());
  });

  it("edits share every subtree off the edited spine", () => {
    for (const seed of SEEDS) {
      const r = rng(seed * 7);
      let game = createGame();
      for (let i = 0; i < 40; i++) {
        const res = applyOp(game, randomOp(game, r));
        if (res.ok) game = res.value.game;
      }
      const visits = [...walk(game)];
      const target = r.pick(visits);
      const edited = (
        setComment(game, target.path, "after", `edit-${seed}`) as Extract<EditResult, { ok: true }>
      ).value.game;
      const spine = new Set<string>();
      let p = "";
      spine.add(p);
      for (const id of target.path === "" ? [] : target.path.split(".")) {
        p = p === "" ? id : `${p}.${id}`;
        spine.add(p);
      }
      for (const v of visits) {
        const same = nodeAt(edited, v.path) === v.node;
        const onSpine = spine.has(v.path);
        // Spine nodes are copied; the target's own subtree below it is shared; the rest is shared.
        if (onSpine) expect(same).toBe(false);
        else expect(same).toBe(true);
      }
    }
  });
});
