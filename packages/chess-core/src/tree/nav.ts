import { type Position, startingPosition } from "../position.ts";
import { hashPosition, toHex } from "../zobrist.ts";
import { EMPTY_COMMENTS, type Game, type GameResult, type Node, type Path } from "./types.ts";

export const ROOT_ID = "0";
export const ROOT_PATH: Path = "";

export function hashKey(position: Position): string {
  return toHex(hashPosition(position));
}

export function createRootNode(position: Position): Node {
  return {
    id: ROOT_ID,
    move: null,
    position,
    hash: hashKey(position),
    children: [],
    comments: EMPTY_COMMENTS,
    nags: [],
    clock: null,
    eval: null,
    shapes: [],
  };
}

export interface CreateGameOptions {
  readonly position?: Position;
  readonly headers?: Readonly<Record<string, string>>;
  readonly result?: GameResult;
}

export function createGame(options: CreateGameOptions = {}): Game {
  return {
    headers: options.headers ?? {},
    result: options.result ?? "*",
    root: createRootNode(options.position ?? startingPosition()),
    nextId: 1,
  };
}

// --- paths -----------------------------------------------------------------------------------

export const pathIds = (path: Path): string[] => (path === "" ? [] : path.split("."));
export const joinPath = (parent: Path, id: string): Path =>
  parent === "" ? id : `${parent}.${id}`;
/** The path of the parent; the root's parent is the root. */
export const parentPath = (path: Path): Path => path.slice(0, Math.max(0, path.lastIndexOf(".")));
/** Id of the node a path points at; null for the root path. */
export const lastId = (path: Path): string | null =>
  path === "" ? null : path.slice(path.lastIndexOf(".") + 1);
/** Plies from the root (the root is 0). */
export const plyOf = (path: Path): number => pathIds(path).length;

// --- lookup ----------------------------------------------------------------------------------

/** Nodes from the root down to `path` inclusive, or null if the path does not exist. */
export function chainAt(game: Game, path: Path): Node[] | null {
  const chain: Node[] = [game.root];
  let node = game.root;
  for (const id of pathIds(path)) {
    const next = node.children.find((c) => c.id === id);
    if (next === undefined) return null;
    chain.push(next);
    node = next;
  }
  return chain;
}

export function nodeAt(game: Game, path: Path): Node | undefined {
  let node = game.root;
  for (const id of pathIds(path)) {
    const next = node.children.find((c) => c.id === id);
    if (next === undefined) return undefined;
    node = next;
  }
  return node;
}

export function parentOf(game: Game, path: Path): Node | undefined {
  return path === "" ? undefined : nodeAt(game, parentPath(path));
}

/** Other children of the same parent (the alternatives to this move), in order. */
export function siblings(game: Game, path: Path): readonly Node[] {
  const id = lastId(path);
  const parent = parentOf(game, path);
  if (id === null || parent === undefined) return [];
  return parent.children.filter((c) => c.id !== id);
}

/** True when every step of the path is the first child (the node is on the mainline). */
export function isMainline(game: Game, path: Path): boolean {
  let node = game.root;
  for (const id of pathIds(path)) {
    if (node.children[0]?.id !== id) return false;
    node = node.children[0];
  }
  return true;
}

// --- traversal -------------------------------------------------------------------------------

export interface Visit {
  readonly node: Node;
  readonly path: Path;
}

/** Root first, then the mainline continuation, to the end of the main line. */
export function* mainline(game: Game): Generator<Visit> {
  let node = game.root;
  let path = ROOT_PATH;
  yield { node, path };
  while (node.children[0] !== undefined) {
    node = node.children[0];
    path = joinPath(path, node.id);
    yield { node, path };
  }
}

export function mainlineEnd(game: Game): Path {
  let last = ROOT_PATH;
  for (const v of mainline(game)) last = v.path;
  return last;
}

/** Depth-first pre-order over the whole tree (root included); children in display order. */
export function* walk(game: Game): Generator<Visit> {
  const stack: Visit[] = [{ node: game.root, path: ROOT_PATH }];
  while (stack.length > 0) {
    const visit = stack.pop() as Visit;
    yield visit;
    const kids = visit.node.children;
    for (let i = kids.length - 1; i >= 0; i--) {
      const node = kids[i] as Node;
      stack.push({ node, path: joinPath(visit.path, node.id) });
    }
  }
}

/** Path of the node with this id, or undefined. O(n); keep a Map if you call it in a loop. */
export function pathTo(game: Game, id: string): Path | undefined {
  for (const v of walk(game)) if (v.node.id === id) return v.path;
  return undefined;
}

export function nodeCount(game: Game): number {
  let n = 0;
  for (const _ of walk(game)) n++;
  return n;
}
