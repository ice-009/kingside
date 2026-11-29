import type { Move } from "../move.ts";
import { moveToUci } from "../move.ts";
import { legalMoves } from "../movegen.ts";
import { addMove, type EditResult } from "./edit.ts";
import { createGame, nodeAt } from "./nav.ts";
import type { Game, Path } from "./types.ts";

/** Test-only: the legal move at `path` with this UCI text. */
export function uci(game: Game, path: Path, text: string): Move {
  const node = nodeAt(game, path);
  if (node === undefined) throw new Error(`no node at ${path}`);
  const m = legalMoves(node.position).find((x) => moveToUci(x) === text);
  if (m === undefined) throw new Error(`illegal ${text} at "${path}"`);
  return m;
}

export function unwrap(r: EditResult): { game: Game; path: Path } {
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  return r.value;
}

/** Plays UCI moves one after another from `path`, returning the final game and path. */
export function play(game: Game, path: Path, ...moves: string[]): { game: Game; path: Path } {
  let state = { game, path };
  for (const m of moves) {
    state = unwrap(addMove(state.game, state.path, uci(state.game, state.path, m)));
  }
  return state;
}

/**
 * 1. e4 e5 2. Nf3 (2. Bc4 Nf6) (2. d4 exd4) 2... Nc6
 * Returns the game and the paths of the interesting nodes.
 */
export function sampleGame() {
  const g0 = createGame({ headers: { Event: "Test" } });
  const main = play(g0, "", "e2e4", "e7e5", "g1f3", "b8c6");
  const e5 = main.path.split(".").slice(0, 2).join(".");
  const bc4 = play(main.game, e5, "f1c4", "g8f6");
  const d4 = play(bc4.game, e5, "d2d4", "e5d4");
  const ids = main.path.split(".");
  return {
    game: d4.game,
    e4: ids[0] as string,
    e5,
    nf3: ids.slice(0, 3).join("."),
    nc6: main.path,
    bc4: `${e5}.${bc4.path.split(".")[2]}`,
    nf6: bc4.path,
    d4: `${e5}.${d4.path.split(".")[2]}`,
    exd4: d4.path,
  };
}
