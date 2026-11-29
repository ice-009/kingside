import { parseFen, toFen } from "../fen.ts";
import { type Move, MoveFlag, movesEqual } from "../move.ts";
import { legalMoves, makeMove } from "../movegen.ts";
import { err, ok, type Result } from "../result.ts";
import { isSquare } from "../square.ts";
import { createRootNode, hashKey } from "./nav.ts";
import {
  BRUSHES,
  EMPTY_COMMENTS,
  type Eval,
  GAME_RESULTS,
  type Game,
  type GameResult,
  type Node,
  type Shape,
  type TreeError,
} from "./types.ts";

/**
 * Serialised form, versioned for storage and sync. Defaults are omitted, so a bare game is small.
 * Positions are not stored: the root's FEN plus the moves rebuild (and re-validate) everything.
 *
 *   GameJSON { version: 1, headers, result, nextId, fen, root: NodeJSON }
 *   NodeJSON { id, move?: {from, to, promotion?, flag?}, before?, after?, nags?, clock?,
 *              eval?: {cp} | {mate}, shapes?: [{orig, dest?, brush}], children?: NodeJSON[] }
 *
 * `move` is absent on the root. Bump `GAME_JSON_VERSION` and add a migration in `fromJSON` when
 * the shape changes; never reinterpret an old version silently.
 */
export const GAME_JSON_VERSION = 1;

export interface NodeJSON {
  id: string;
  move?: { from: number; to: number; promotion?: number; flag?: number };
  before?: string;
  after?: string;
  nags?: number[];
  clock?: number;
  eval?: Eval;
  shapes?: { orig: number; dest?: number; brush: string }[];
  children?: NodeJSON[];
}

export interface GameJSON {
  version: number;
  headers: Record<string, string>;
  result: string;
  nextId: number;
  fen: string;
  root: NodeJSON;
}

function nodeToJSON(node: Node): NodeJSON {
  const out: NodeJSON = { id: node.id };
  if (node.move !== null) {
    out.move = { from: node.move.from, to: node.move.to };
    if (node.move.promotion !== null) out.move.promotion = node.move.promotion;
    if (node.move.flag !== MoveFlag.Normal) out.move.flag = node.move.flag;
  }
  if (node.comments.before !== "") out.before = node.comments.before;
  if (node.comments.after !== "") out.after = node.comments.after;
  if (node.nags.length > 0) out.nags = [...node.nags];
  if (node.clock !== null) out.clock = node.clock;
  if (node.eval !== null) out.eval = { ...node.eval };
  if (node.shapes.length > 0) {
    out.shapes = node.shapes.map((s) =>
      s.dest === null
        ? { orig: s.orig, brush: s.brush }
        : { orig: s.orig, dest: s.dest, brush: s.brush },
    );
  }
  if (node.children.length > 0) out.children = node.children.map(nodeToJSON);
  return out;
}

export function toJSON(game: Game): GameJSON {
  return {
    version: GAME_JSON_VERSION,
    headers: { ...game.headers },
    result: game.result,
    nextId: game.nextId,
    fen: toFen(game.root.position),
    root: nodeToJSON(game.root),
  };
}

// --- parsing ---------------------------------------------------------------------------------

const bad = (message: string) => err({ code: "invalid-json", message } as TreeError);
/** Loose view of untrusted JSON: every field we might read, all `unknown`. */
interface Raw {
  id?: unknown;
  move?: unknown;
  from?: unknown;
  to?: unknown;
  promotion?: unknown;
  flag?: unknown;
  before?: unknown;
  after?: unknown;
  nags?: unknown;
  clock?: unknown;
  eval?: unknown;
  cp?: unknown;
  mate?: unknown;
  shapes?: unknown;
  orig?: unknown;
  dest?: unknown;
  brush?: unknown;
  children?: unknown;
  version?: unknown;
  fen?: unknown;
  headers?: unknown;
  result?: unknown;
  nextId?: unknown;
  root?: unknown;
}
const isObj = (v: unknown): v is Raw => typeof v === "object" && v !== null && !Array.isArray(v);

function decodeNode(
  raw: unknown,
  parent: Node | null,
  seen: Set<string>,
  game: { root: Node },
): Result<Node, TreeError> {
  if (!isObj(raw)) return bad("node must be an object");
  const { id } = raw;
  if (typeof id !== "string" || !/^[0-9a-z]{1,10}$/.test(id)) return bad("node id is invalid");
  if (seen.has(id)) return err({ code: "duplicate-id", message: `duplicate node id "${id}"` });
  seen.add(id);

  let base: Node;
  if (parent === null) {
    base = game.root;
  } else {
    const m = raw.move;
    if (!isObj(m) || !isSquare(m.from as number) || !isSquare(m.to as number)) {
      return bad(`node ${id}: bad move`);
    }
    const move: Move = {
      from: m.from as number,
      to: m.to as number,
      promotion: (m.promotion ?? null) as Move["promotion"],
      flag: (m.flag ?? MoveFlag.Normal) as Move["flag"],
    };
    const legal = legalMoves(parent.position).find((x) => movesEqual(x, move));
    if (legal === undefined)
      return err({ code: "illegal-move", message: `node ${id}: illegal move` });
    const position = makeMove(parent.position, legal);
    base = { ...createRootNode(position), id, move: legal, hash: hashKey(position) };
  }

  const before = raw.before ?? "";
  const after = raw.after ?? "";
  if (typeof before !== "string" || typeof after !== "string")
    return bad(`node ${id}: bad comment`);
  const nags = raw.nags ?? [];
  if (
    !Array.isArray(nags) ||
    !nags.every((n) => Number.isInteger(n) && n >= 1 && n <= 255) ||
    new Set(nags).size !== nags.length
  ) {
    return bad(`node ${id}: bad nags`);
  }
  const clock = raw.clock ?? null;
  if (clock !== null && !(typeof clock === "number" && Number.isFinite(clock) && clock >= 0)) {
    return bad(`node ${id}: bad clock`);
  }
  let evaluation: Eval | null = null;
  if (raw.eval !== undefined) {
    const e = raw.eval;
    if (isObj(e) && Number.isInteger(e.cp)) evaluation = { cp: e.cp as number };
    else if (isObj(e) && Number.isInteger(e.mate)) evaluation = { mate: e.mate as number };
    else return bad(`node ${id}: bad eval`);
  }
  const shapes: Shape[] = [];
  for (const s of (raw.shapes ?? []) as unknown[]) {
    if (!isObj(s) || !isSquare(s.orig as number)) return bad(`node ${id}: bad shape`);
    const dest = s.dest ?? null;
    if (dest !== null && !isSquare(dest as number)) return bad(`node ${id}: bad shape`);
    if (!BRUSHES.includes(s.brush as never)) return bad(`node ${id}: bad brush`);
    shapes.push({
      orig: s.orig as number,
      dest: dest as number | null,
      brush: s.brush as Shape["brush"],
    });
  }
  const rawChildren = raw.children ?? [];
  if (!Array.isArray(rawChildren)) return bad(`node ${id}: children must be an array`);

  const node: Node = {
    ...base,
    comments: before === "" && after === "" ? EMPTY_COMMENTS : { before, after },
    nags: [...nags].sort((a, b) => a - b),
    clock,
    eval: evaluation,
    shapes,
  };
  const children: Node[] = [];
  for (const c of rawChildren) {
    const r = decodeNode(c, node, seen, game);
    if (!r.ok) return r;
    children.push(r.value);
  }
  return ok({ ...node, children });
}

/** Validates and rebuilds a game from stored JSON. Illegal moves, duplicate ids etc. are errors, never exceptions. */
export function fromJSON(raw: unknown): Result<Game, TreeError> {
  if (!isObj(raw)) return bad("game must be an object");
  if (raw.version !== GAME_JSON_VERSION) return bad(`unsupported version ${String(raw.version)}`);
  if (typeof raw.fen !== "string") return bad("fen must be a string");
  const fen = parseFen(raw.fen);
  if (!fen.ok) return bad(`bad fen: ${fen.error.message}`);
  if (!isObj(raw.headers) || !Object.values(raw.headers).every((v) => typeof v === "string")) {
    return bad("headers must map strings to strings");
  }
  if (!GAME_RESULTS.includes(raw.result as GameResult)) return bad("bad result");
  if (!isObj(raw.root) || raw.root.id !== "0" || raw.root.move !== undefined) {
    return bad("root must have id 0 and no move");
  }
  const seen = new Set<string>();
  const decoded = decodeNode(raw.root, null, seen, { root: createRootNode(fen.value) });
  if (!decoded.ok) return decoded;
  const maxId = Math.max(...[...seen].map((s) => Number.parseInt(s, 36)));
  if (!Number.isInteger(raw.nextId) || (raw.nextId as number) <= maxId) {
    return bad("nextId must exceed every node id");
  }
  return ok({
    headers: raw.headers as Record<string, string>,
    result: raw.result as GameResult,
    root: decoded.value,
    nextId: raw.nextId as number,
  });
}
