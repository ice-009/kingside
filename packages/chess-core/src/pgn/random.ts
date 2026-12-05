// Test-only: seeded random games and game trees for the PGN property tests (parser and writer).
// Everything is driven by one seeded PRNG, so a failing case reproduces from its seed alone.
import { chess960Position } from "../chess960.ts";
import type { Move } from "../move.ts";
import { legalMoves, makeMove } from "../movegen.ts";
import { moveToSan } from "../notation.ts";
import { type Position, startingPosition } from "../position.ts";
import {
  addMove,
  addNag,
  createGame,
  type EditResult,
  GAME_RESULTS,
  type Game,
  type Path,
  type Shape,
  setClock,
  setComment,
  setEval,
  setShapes,
  walk,
} from "../tree/index.ts";

/** Deterministic PRNG (mulberry32): numbers in [0, 1). A failure reproduces from its seed. */
export function seededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A random mainline from the standard start, with its moves and their SAN. */
export interface RandomGame {
  readonly moves: readonly Move[];
  readonly sans: readonly string[];
}

/** Plays up to `maxPlies - 1` random legal moves from the standard start. */
export function randomGame(rand: () => number, maxPlies: number): RandomGame {
  let pos: Position = startingPosition();
  const moves: Move[] = [];
  const sans: string[] = [];
  const plies = Math.floor(rand() * maxPlies);
  for (let i = 0; i < plies; i++) {
    const legal = legalMoves(pos);
    if (legal.length === 0) break;
    const m = legal[Math.floor(rand() * legal.length)] as Move;
    sans.push(moveToSan(pos, m));
    moves.push(m);
    pos = makeMove(pos, m);
  }
  return { moves, sans };
}

export interface RandomTreeOptions {
  /**
   * Only produce what PGN can represent exactly. PGN has a "before the move" comment slot only
   * at the start of a variation (elsewhere `{x}` reads as the previous move's "after" comment),
   * so with this set, `before` comments appear only on a variation's first move.
   */
  readonly representable: boolean;
}

// Comment words chosen to hit every special case of the writer: braces, brackets that look
// like a tag pair or a command, quotes, backslashes, `;`, `%`, results and NAG look-alikes.
const WORDS = [
  "good",
  "a",
  "Nf3",
  "1-0",
  "*",
  "(",
  ")",
  "{",
  "}",
  "[Event",
  '"x"]',
  "[%foo",
  "bar]",
  "%",
  ";",
  "\\",
  "$1",
  "!?",
  "é",
  "Ünïcödé",
  "x".repeat(90),
];
const TAG_VALUES = ["?", "Kingside", 'say "hi"', "back\\slash", "Zürich", "", "2026.12.05"];
const EXTRA_TAGS = ["WhiteElo", "BlackElo", "ECO", "Annotator", "TimeControl", "Opening"];

/** A random game tree: start position, headers, variations and every kind of annotation. */
export function randomTree(rand: () => number, options: RandomTreeOptions): Game {
  const int = (n: number) => Math.floor(rand() * n);
  const pick = <T>(xs: readonly T[]): T => xs[int(xs.length)] as T;

  // Start: standard, a Chess960 start, or some random plies in (Black to move, move 7, ...).
  let start = rand() < 0.3 ? (chess960Position(int(960)) as Position) : startingPosition();
  if (rand() < 0.3) {
    for (let i = int(25); i > 0; i--) {
      const legal = legalMoves(start);
      if (legal.length === 0) break;
      start = makeMove(start, pick(legal));
    }
  }
  const headers: Record<string, string> = {};
  for (const name of ["Event", "Site", "Date", "Round", "White", "Black", ...EXTRA_TAGS]) {
    if (rand() < 0.5) headers[name] = pick(TAG_VALUES);
  }
  let game = createGame({ position: start, headers, result: pick(GAME_RESULTS) });
  const edit = (r: EditResult): Path => {
    if (!r.ok) throw new Error(r.error.message);
    game = r.value.game;
    return r.value.path;
  };
  const extend = (from: Path, plies: number): void => {
    let at = from;
    for (let i = 0; i < plies; i++) {
      const node = [...walk(game)].find((v) => v.path === at)?.node;
      const legal = node === undefined ? [] : legalMoves(node.position);
      if (legal.length === 0) return;
      at = edit(addMove(game, at, pick(legal)));
    }
  };

  extend("", int(40));
  // Variations: an alternative to a random existing move, possibly inside another variation.
  for (let v = int(6); v > 0; v--) {
    const moves = [...walk(game)].filter((x) => x.path !== "");
    if (moves.length === 0) break;
    const target = pick(moves).path;
    extend(target.includes(".") ? target.slice(0, target.lastIndexOf(".")) : "", 1 + int(6));
  }

  // Annotations on random nodes.
  const visits = [...walk(game)];
  const variationStarts = new Set<Path>();
  for (const v of visits) {
    v.node.children.slice(1).forEach((c) => {
      variationStarts.add(v.path === "" ? c.id : `${v.path}.${c.id}`);
    });
  }
  const text = () => Array.from({ length: 1 + int(8) }, () => pick(WORDS)).join(" ");
  for (const { path } of visits) {
    if (rand() < 0.25) edit(setComment(game, path, "after", text()));
    const beforeOk = options.representable ? variationStarts.has(path) : true;
    if (beforeOk && rand() < 0.3) edit(setComment(game, path, "before", text()));
    // NAGs belong to moves; the root (before the first move) takes comments and commands only.
    for (let k = path !== "" && rand() < 0.3 ? 1 + int(3) : 0; k > 0; k--) {
      edit(addNag(game, path, rand() < 0.6 ? 1 + int(6) : 1 + int(255)));
    }
    // Milliseconds as an integer, divided once: exactly the number the parser computes.
    if (rand() < 0.3) edit(setClock(game, path, int(4 * 3600 * 1000) / 1000));
    if (rand() < 0.2)
      edit(setEval(game, path, rand() < 0.8 ? { cp: int(6000) - 3000 } : { mate: int(40) - 20 }));
    if (rand() < 0.15) {
      const shapes: Shape[] = Array.from({ length: 1 + int(3) }, () => {
        const orig = int(64);
        const dest = rand() < 0.5 ? null : (orig + 1 + int(63)) % 64;
        return { orig, dest, brush: pick(["green", "red", "yellow", "blue"] as const) };
      });
      edit(setShapes(game, path, shapes));
    }
  }
  return game;
}
