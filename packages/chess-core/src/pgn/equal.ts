// "Same content" for PGN round trips. A PGN file is one of many spellings of a game: `1.e4` and
// `1. e4`, `{a  b}` and `{a b}`, tags in any order. Round-trip tests need an equality that ignores
// the spelling and compares what a reader of the file learns. This file is that definition.
import { movesEqual } from "../move.ts";
import { positionsEqual } from "../position.ts";
import type { Eval, Game, Node, Shape } from "../tree/types.ts";
import { needsChess960, ROSTER_PLACEHOLDERS } from "./writer.ts";

/** Comment whitespace is layout, not content: a wrapped comment reads back with line breaks. */
const words = (text: string): string => text.split(/\s+/).filter(Boolean).join(" ");

const evalKey = (e: Eval | null): string =>
  e === null ? "-" : "mate" in e ? `#${e.mate}` : `${e.cp}`;
/** Shapes are a set drawn on the board: their order carries no meaning. */
const shapesKey = (shapes: readonly Shape[]): string =>
  shapes
    .map((s) => `${s.brush}:${s.orig}-${s.dest ?? ""}`)
    .sort()
    .join(",");

/**
 * The headers as content: sorted by name, without the tags that restate the tree (`SetUp`, `FEN`:
 * the start position is compared directly; `Result`: `game.result` is compared), without roster
 * tags that only hold their "unknown" placeholder (PGN's own way of saying "absent"), and with
 * `Variant "Chess960"` implied when the start position's castling rights require it.
 */
function headerKey(game: Game): string {
  const entries = Object.entries(game.headers).filter(
    ([name, value]) =>
      name !== "SetUp" &&
      name !== "FEN" &&
      name !== "Result" &&
      ROSTER_PLACEHOLDERS[name] !== value &&
      /^[A-Za-z0-9_-]+$/.test(name),
  );
  if (game.headers["Variant"] === undefined && needsChess960(game.root.position)) {
    entries.push(["Variant", "Chess960"]);
  }
  entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return JSON.stringify(entries);
}

function nodeDiff(a: Node, b: Node, isRoot: boolean): string | null {
  if (a.move !== null && b.move !== null ? !movesEqual(a.move, b.move) : a.move !== b.move)
    return "different move";
  // The root has a single comment slot in PGN (before the first move), so its two slots are one.
  const comments = (n: Node) =>
    isRoot
      ? words(`${n.comments.before} ${n.comments.after}`)
      : `${words(n.comments.before)}|${words(n.comments.after)}`;
  if (comments(a) !== comments(b))
    return `comments ${JSON.stringify(comments(a))} vs ${JSON.stringify(comments(b))}`;
  if (a.nags.join(",") !== b.nags.join(",")) return `NAGs [${a.nags}] vs [${b.nags}]`;
  if (a.clock !== b.clock) return `clock ${a.clock} vs ${b.clock}`;
  if (evalKey(a.eval) !== evalKey(b.eval)) return `eval ${evalKey(a.eval)} vs ${evalKey(b.eval)}`;
  if (shapesKey(a.shapes) !== shapesKey(b.shapes))
    return `shapes ${shapesKey(a.shapes)} vs ${shapesKey(b.shapes)}`;
  if (a.children.length !== b.children.length)
    return `${a.children.length} vs ${b.children.length} continuations`;
  return null;
}

/**
 * Compares two games by what PGN can carry, and returns a description of the first difference,
 * or null when they are equal. Equal means:
 *
 * - same start position, same result, same headers (see `headerKey` for the normalisation);
 * - the same tree shape, node by node: same move, same children in the same order (child 0 is
 *   the mainline, so variation order matters);
 * - per node: same comment words (whitespace ignored), same NAGs, clock, eval, and the same set
 *   of arrows and squares.
 *
 * Ignored: node ids, `nextId` and hashes (the parser assigns ids; hashes follow from moves).
 */
export function gameContentDiff(a: Game, b: Game): string | null {
  if (!positionsEqual(a.root.position, b.root.position)) return "different start position";
  if (a.result !== b.result) return `result ${a.result} vs ${b.result}`;
  if (headerKey(a) !== headerKey(b)) return `headers ${headerKey(a)} vs ${headerKey(b)}`;
  // Iterative walk with a path for the message: long games must not grow the call stack.
  const stack: [Node, Node, string][] = [[a.root, b.root, "root"]];
  for (let top = stack.pop(); top !== undefined; top = stack.pop()) {
    const [x, y, where] = top;
    const diff = nodeDiff(x, y, where === "root");
    if (diff !== null) return `${where}: ${diff}`;
    x.children.forEach((c, i) => {
      stack.push([c, y.children[i] as Node, `${where === "root" ? "" : `${where}.`}${i}`]);
    });
  }
  return null;
}
