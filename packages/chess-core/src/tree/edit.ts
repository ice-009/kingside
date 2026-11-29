import { type Move, movesEqual } from "../move.ts";
import { legalMoves, makeMove } from "../movegen.ts";
import { err, ok, type Result } from "../result.ts";
import { isSquare } from "../square.ts";
import { chainAt, hashKey, joinPath, lastId, parentPath, pathIds, walk } from "./nav.ts";
import {
  BRUSHES,
  type Edit,
  EMPTY_COMMENTS,
  type Eval,
  GAME_RESULTS,
  type Game,
  type GameResult,
  type Node,
  type Path,
  type Shape,
  type TreeError,
} from "./types.ts";

// Every function here is pure and follows one rule: if nothing would change, return the SAME
// game object; otherwise copy only the spine from the root to the edited node (path copying) and
// reuse every other node by reference. UIs can therefore use `===` to skip re-rendering.

export type EditResult = Result<Edit, TreeError>;

const fail = (code: TreeError["code"], message: string): EditResult => err({ code, message });
const badPath = (path: Path): EditResult => fail("invalid-path", `no node at path "${path}"`);

const ID_PATTERN = /^[0-9a-z]{1,10}$/;

/** Copies the spine to the node at `ids` and applies `fn` to it. `fn` returning its input is a no-op. */
function replaceAt(node: Node, ids: readonly string[], depth: number, fn: (n: Node) => Node): Node {
  if (depth === ids.length) return fn(node);
  const i = node.children.findIndex((c) => c.id === ids[depth]);
  const child = node.children[i] as Node;
  const next = replaceAt(child, ids, depth + 1, fn);
  if (next === child) return node;
  const children = node.children.slice();
  children[i] = next;
  return { ...node, children };
}

/** Applies a node-local change at `path` (any node, root included); `focus` is the returned path. */
function updateNode(game: Game, path: Path, fn: (n: Node) => Node, focus: Path = path): EditResult {
  if (chainAt(game, path) === null) return badPath(path);
  const root = replaceAt(game.root, pathIds(path), 0, fn);
  return ok({ game: root === game.root ? game : { ...game, root }, path: focus });
}

// --- moves -----------------------------------------------------------------------------------

/**
 * Plays `move` from the node at `parent`. If a child already has that move, nothing is added and
 * the existing child's path is returned (the same game object). Illegal moves are rejected.
 * `id` lets a replayed op log or a sync peer fix the id; otherwise the next counter value is used.
 */
export function addMove(game: Game, parent: Path, move: Move, id?: string): EditResult {
  const chain = chainAt(game, parent);
  if (chain === null) return badPath(parent);
  const parentNode = chain[chain.length - 1] as Node;
  const existing = parentNode.children.find((c) => c.move !== null && movesEqual(c.move, move));
  if (existing !== undefined) return ok({ game, path: joinPath(parent, existing.id) });
  const legal = legalMoves(parentNode.position).find((m) => movesEqual(m, move));
  if (legal === undefined) return fail("illegal-move", `illegal move ${move.from}-${move.to}`);

  let newId = game.nextId.toString(36);
  if (id !== undefined) {
    if (!ID_PATTERN.test(id) || id === "0") return fail("invalid-value", `bad node id "${id}"`);
    for (const v of walk(game)) {
      if (v.node.id === id) return fail("duplicate-id", `node id "${id}" is already used`);
    }
    newId = id;
  }
  const nextId = Math.max(game.nextId, Number.parseInt(newId, 36) + 1);

  const position = makeMove(parentNode.position, legal);
  const node: Node = {
    id: newId,
    move: legal,
    position,
    hash: hashKey(position),
    children: [],
    comments: EMPTY_COMMENTS,
    nags: [],
    clock: null,
    eval: null,
    shapes: [],
  };
  const root = replaceAt(game.root, pathIds(parent), 0, (n) => ({
    ...n,
    children: [...n.children, node],
  }));
  return ok({ game: { ...game, root, nextId }, path: joinPath(parent, newId) });
}

// --- structure -------------------------------------------------------------------------------

/** Removes the node and everything below it. Deleting the mainline move promotes the next variation. Focus moves to the parent. */
export function deleteVariation(game: Game, path: Path): EditResult {
  if (path === "") return fail("root-not-allowed", "the root cannot be deleted");
  const id = lastId(path);
  const parent = parentPath(path);
  if (chainAt(game, path) === null) return badPath(path);
  return updateNode(game, parent, (n) => ({
    ...n,
    children: n.children.filter((c) => c.id !== id),
  }));
}

/** Moves a variation one place earlier among its siblings. Already first: no-op. Paths do not change. */
export function promoteVariation(game: Game, path: Path): EditResult {
  if (path === "") return fail("root-not-allowed", "the root has no siblings");
  if (chainAt(game, path) === null) return badPath(path);
  const id = lastId(path);
  return updateNode(
    game,
    parentPath(path),
    (n) => {
      const i = n.children.findIndex((c) => c.id === id);
      if (i <= 0) return n;
      const children = n.children.slice();
      children[i - 1] = n.children[i] as Node;
      children[i] = n.children[i - 1] as Node;
      return { ...n, children };
    },
    path,
  );
}

/** Makes the line through `path` the mainline: every ancestor becomes the first child of its parent. */
export function makeMainline(game: Game, path: Path): EditResult {
  if (chainAt(game, path) === null) return badPath(path);
  const ids = pathIds(path);
  const front = (node: Node, depth: number): Node => {
    if (depth === ids.length) return node;
    const i = node.children.findIndex((c) => c.id === ids[depth]);
    const child = node.children[i] as Node;
    const next = front(child, depth + 1);
    if (next === child && i === 0) return node;
    const children = node.children.filter((_, j) => j !== i);
    children.unshift(next);
    return { ...node, children };
  };
  const root = front(game.root, 0);
  return ok({ game: root === game.root ? game : { ...game, root }, path });
}

/** Removes everything after the node (all its children). The node itself stays. */
export function truncateAfter(game: Game, path: Path): EditResult {
  return updateNode(game, path, (n) => (n.children.length === 0 ? n : { ...n, children: [] }));
}

// --- annotations -----------------------------------------------------------------------------

export type CommentSlot = "before" | "after";

/** Sets the comment before or after the move; an empty string clears it. */
export function setComment(game: Game, path: Path, slot: CommentSlot, text: string): EditResult {
  return updateNode(game, path, (n) => {
    if (n.comments[slot] === text) return n;
    const comments = { ...n.comments, [slot]: text };
    return {
      ...n,
      comments: comments.before === "" && comments.after === "" ? EMPTY_COMMENTS : comments,
    };
  });
}

const validNag = (nag: number): boolean => Number.isInteger(nag) && nag >= 1 && nag <= 255;

export function addNag(game: Game, path: Path, nag: number): EditResult {
  if (!validNag(nag)) return fail("invalid-value", `NAG must be an integer 1..255, got ${nag}`);
  return updateNode(game, path, (n) =>
    n.nags.includes(nag) ? n : { ...n, nags: [...n.nags, nag].sort((a, b) => a - b) },
  );
}

export function removeNag(game: Game, path: Path, nag: number): EditResult {
  return updateNode(game, path, (n) =>
    n.nags.includes(nag) ? { ...n, nags: n.nags.filter((x) => x !== nag) } : n,
  );
}

export function toggleNag(game: Game, path: Path, nag: number): EditResult {
  const node = chainAt(game, path)?.at(-1);
  if (node === undefined) return badPath(path);
  return node.nags.includes(nag) ? removeNag(game, path, nag) : addNag(game, path, nag);
}

const sameShape = (a: Shape, b: Shape): boolean =>
  a.orig === b.orig && a.dest === b.dest && a.brush === b.brush;

export function setShapes(game: Game, path: Path, shapes: readonly Shape[]): EditResult {
  for (const s of shapes) {
    const okDest = s.dest === null || isSquare(s.dest);
    if (!isSquare(s.orig) || !okDest || !BRUSHES.includes(s.brush)) {
      return fail("invalid-value", "shape has a bad square or brush");
    }
  }
  return updateNode(game, path, (n) =>
    n.shapes.length === shapes.length && n.shapes.every((s, i) => sameShape(s, shapes[i] as Shape))
      ? n
      : { ...n, shapes: shapes.map((s) => ({ orig: s.orig, dest: s.dest, brush: s.brush })) },
  );
}

/** Seconds left on the mover's clock after this move (`[%clk]`); null clears. */
export function setClock(game: Game, path: Path, clock: number | null): EditResult {
  if (clock !== null && !(Number.isFinite(clock) && clock >= 0)) {
    return fail("invalid-value", `clock must be a non-negative number, got ${clock}`);
  }
  return updateNode(game, path, (n) => (n.clock === clock ? n : { ...n, clock }));
}

const sameEval = (a: Eval | null, b: Eval | null): boolean => {
  if (a === null || b === null) return a === b;
  if ("cp" in a) return "cp" in b && a.cp === b.cp;
  return "mate" in b && a.mate === b.mate;
};

export function setEval(game: Game, path: Path, evaluation: Eval | null): EditResult {
  if (evaluation !== null) {
    const value = "cp" in evaluation ? evaluation.cp : evaluation.mate;
    if (!Number.isInteger(value)) return fail("invalid-value", "eval must be an integer");
  }
  return updateNode(game, path, (n) =>
    sameEval(n.eval, evaluation) ? n : { ...n, eval: evaluation ? { ...evaluation } : null },
  );
}

// --- game-level fields -----------------------------------------------------------------------

/** Sets (or, with null, removes) a PGN header tag. Returns the root path as focus. */
export function setHeader(game: Game, key: string, value: string | null): EditResult {
  if (key === "") return fail("invalid-value", "header key must not be empty");
  if (value === null) {
    if (!(key in game.headers)) return ok({ game, path: "" });
    const { [key]: _removed, ...rest } = game.headers;
    return ok({ game: { ...game, headers: rest }, path: "" });
  }
  if (game.headers[key] === value) return ok({ game, path: "" });
  return ok({ game: { ...game, headers: { ...game.headers, [key]: value } }, path: "" });
}

export function setResult(game: Game, result: GameResult): EditResult {
  if (!GAME_RESULTS.includes(result)) return fail("invalid-value", `bad result "${result}"`);
  return ok({ game: result === game.result ? game : { ...game, result }, path: "" });
}
