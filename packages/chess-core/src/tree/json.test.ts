import { describe, expect, it } from "vitest";
import { chess960Position } from "../chess960.ts";
import { parseFen } from "../fen.ts";
import type { Move } from "../move.ts";
import { legalMoves } from "../movegen.ts";
import { addMove, addNag, setClock, setComment, setEval, setShapes } from "./edit.ts";
import { play, sampleGame, unwrap } from "./fixtures.ts";
import { fromJSON, type GameJSON, toJSON } from "./json.ts";
import { createGame } from "./nav.ts";

/** The first child of the root, loosely typed so tests can corrupt it. */
interface Corrupt {
  move?: { from: number; to: number };
  id?: unknown;
  nags?: unknown;
  after?: unknown;
  clock?: unknown;
  eval?: unknown;
  shapes?: unknown;
}
function kid(j: GameJSON): Corrupt {
  return (j.root.children as Corrupt[])[0] as Corrupt;
}

function annotated() {
  const s = sampleGame();
  let g = unwrap(setComment(s.game, s.e4, "after", "King's pawn")).game;
  g = unwrap(setComment(g, s.e4, "before", "Here we go")).game;
  g = unwrap(addNag(g, s.e4, 1)).game;
  g = unwrap(setClock(g, s.e4, 299.5)).game;
  g = unwrap(setEval(g, s.e5, { cp: 20 })).game;
  g = unwrap(setEval(g, s.nf3, { mate: 3 })).game;
  g = unwrap(
    setShapes(g, s.e4, [
      { orig: 12, dest: 28, brush: "green" },
      { orig: 4, dest: null, brush: "red" },
    ]),
  ).game;
  return { ...s, game: g };
}

describe("JSON", () => {
  it("round-trips a fully annotated game exactly", () => {
    const { game } = annotated();
    const back = fromJSON(JSON.parse(JSON.stringify(toJSON(game))));
    expect(back.ok && back.value).toEqual(game);
  });

  it("round-trips a promotion, castling and en passant line, and Chess960 roots", () => {
    let st = play(
      createGame(),
      "",
      "e2e4",
      "a7a6",
      "e4e5",
      "d7d5",
      "e5d6",
      "a6a5",
      "g1f3",
      "a5a4",
      "f1e2",
      "a4a3",
      "e1g1",
    );
    st = play(st.game, st.path, "a3b2", "d1e1", "b2a1q");
    const back = fromJSON(toJSON(st.game));
    expect(back.ok && back.value).toEqual(st.game);
    const start960 = chess960Position(100);
    expect(start960).not.toBeNull();
    const g960 = createGame({ position: start960 as NonNullable<typeof start960> });
    const first = legalMoves(g960.root.position)[0] as Move;
    const moved = unwrap(addMove(g960, "", first));
    expect(fromJSON(toJSON(moved.game))).toEqual({ ok: true, value: moved.game });
  });

  it("pins the schema (snapshot)", () => {
    const g = createGame({ headers: { Event: "T" }, result: "1-0" });
    let st = play(g, "", "e2e4", "e7e5");
    st = { game: unwrap(setComment(st.game, st.path, "after", "ok")).game, path: st.path };
    st = { game: unwrap(addNag(st.game, st.path, 4)).game, path: st.path };
    expect(toJSON(st.game)).toMatchInlineSnapshot(`
      {
        "fen": "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
        "headers": {
          "Event": "T",
        },
        "nextId": 3,
        "result": "1-0",
        "root": {
          "children": [
            {
              "children": [
                {
                  "after": "ok",
                  "id": "2",
                  "move": {
                    "flag": 1,
                    "from": 52,
                    "to": 36,
                  },
                  "nags": [
                    4,
                  ],
                },
              ],
              "id": "1",
              "move": {
                "flag": 1,
                "from": 12,
                "to": 28,
              },
            },
          ],
          "id": "0",
        },
        "version": 1,
      }
    `);
  });

  it("omits defaults so a bare game is small", () => {
    expect(toJSON(createGame()).root).toEqual({ id: "0" });
  });

  const valid = (): GameJSON => JSON.parse(JSON.stringify(toJSON(annotated().game)));
  const mutate = (fn: (j: GameJSON) => void) => {
    const j = valid();
    fn(j);
    return fromJSON(j);
  };

  it.each<[string, (j: GameJSON) => void, string]>([
    [
      "wrong version",
      (j) => {
        j.version = 2;
      },
      "invalid-json",
    ],
    [
      "bad fen",
      (j) => {
        j.fen = "nope";
      },
      "invalid-json",
    ],
    [
      "non-string fen",
      (j) => {
        (j as { fen: unknown }).fen = 3;
      },
      "invalid-json",
    ],
    [
      "bad headers",
      (j) => {
        Object.assign(j.headers, { X: 1 });
      },
      "invalid-json",
    ],
    [
      "bad result",
      (j) => {
        j.result = "2-0";
      },
      "invalid-json",
    ],
    [
      "root with a move",
      (j) => {
        j.root.move = { from: 12, to: 28 };
      },
      "invalid-json",
    ],
    [
      "nextId too small",
      (j) => {
        j.nextId = 1;
      },
      "invalid-json",
    ],
    [
      "illegal move",
      (j) => {
        (kid(j).move as { from: number; to: number }).to = 44;
      },
      "illegal-move",
    ],
    [
      "bad square",
      (j) => {
        (kid(j).move as { from: number; to: number }).from = 99;
      },
      "invalid-json",
    ],
    [
      "duplicate id",
      (j) => {
        kid(j).id = "0";
      },
      "duplicate-id",
    ],
    [
      "bad id",
      (j) => {
        kid(j).id = "A B";
      },
      "invalid-json",
    ],
    [
      "bad nags",
      (j) => {
        kid(j).nags = [1, 1];
      },
      "invalid-json",
    ],
    [
      "bad comment",
      (j) => {
        kid(j).after = 5;
      },
      "invalid-json",
    ],
    [
      "bad clock",
      (j) => {
        kid(j).clock = -3;
      },
      "invalid-json",
    ],
    [
      "bad eval",
      (j) => {
        kid(j).eval = { cp: 1.5 };
      },
      "invalid-json",
    ],
    [
      "bad shape",
      (j) => {
        kid(j).shapes = [{ orig: 99, brush: "red" }];
      },
      "invalid-json",
    ],
    [
      "bad dest",
      (j) => {
        kid(j).shapes = [{ orig: 1, dest: 99, brush: "red" }];
      },
      "invalid-json",
    ],
    [
      "bad brush",
      (j) => {
        kid(j).shapes = [{ orig: 1, brush: "pink" }];
      },
      "invalid-json",
    ],
    [
      "children not array",
      (j) => {
        (j.root as { children: unknown }).children = 4;
      },
      "invalid-json",
    ],
    [
      "child not object",
      (j) => {
        (j.root as { children: unknown }).children = [4];
      },
      "invalid-json",
    ],
  ])("rejects %s", (_name, fn, code) => {
    expect(mutate(fn)).toMatchObject({ ok: false, error: { code } });
  });

  it("rejects non-objects", () => {
    expect(fromJSON(null)).toMatchObject({ ok: false });
    expect(fromJSON([])).toMatchObject({ ok: false });
  });

  it("parses the start FEN consistently", () => {
    const j = toJSON(createGame());
    expect(parseFen(j.fen).ok).toBe(true);
  });
});
