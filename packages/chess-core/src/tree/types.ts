import type { Move } from "../move.ts";
import type { Position } from "../position.ts";
import type { Square } from "../types.ts";

/**
 * The game tree data model. Everything here is deeply readonly and edits never mutate: every
 * operation in `edit.ts` returns a new `Game` that shares every unchanged `Node` with the old one
 * (path copying). See docs/learn/0017-persistent-data-structures.md.
 */

/** Drawing colours of the board annotation brushes (#231). Same four as `%cal`/`%csl`: G R Y B. */
export const BRUSHES = ["green", "red", "yellow", "blue"] as const;
export type Brush = (typeof BRUSHES)[number];

/** An arrow (`dest` set) or a highlighted square (`dest` null). */
export interface Shape {
  readonly orig: Square;
  readonly dest: Square | null;
  readonly brush: Brush;
}

/** An engine evaluation as stored by `[%eval]`: centipawns, or moves to mate (negative = being mated). */
export type Eval = { readonly cp: number } | { readonly mate: number };

/** PGN has a comment slot before and after each move. Empty string means "no comment". */
export interface Comments {
  readonly before: string;
  readonly after: string;
}

export const EMPTY_COMMENTS: Comments = Object.freeze({ before: "", after: "" });

/**
 * One position in a game. `children[0]` is the mainline continuation, `children[1..]` are the
 * variations, in display order. The root node has `move === null` and holds the starting position.
 */
export interface Node {
  /** Stable, never reused within a game. Base-36, root is "0". */
  readonly id: string;
  /** The move that led here; null only for the root. Canonical object from move generation. */
  readonly move: Move | null;
  /** Position after `move`. Stored eagerly so UI/renderers never replay; shared between versions. */
  readonly position: Position;
  /** Zobrist hash of `position` as 16 hex digits (transposition and repetition detection). */
  readonly hash: string;
  readonly children: readonly Node[];
  readonly comments: Comments;
  /** Numeric Annotation Glyphs ($1..$255), sorted ascending, unique. */
  readonly nags: readonly number[];
  /** Seconds remaining after the move (`[%clk]`), or null. */
  readonly clock: number | null;
  readonly eval: Eval | null;
  readonly shapes: readonly Shape[];
}

export const GAME_RESULTS = ["1-0", "0-1", "1/2-1/2", "*"] as const;
export type GameResult = (typeof GAME_RESULTS)[number];

export interface Game {
  readonly headers: Readonly<Record<string, string>>;
  readonly result: GameResult;
  readonly root: Node;
  /** Next id to hand out (base-36 counter). Only ever grows, so ids are never reused after deletes. */
  readonly nextId: number;
}

/**
 * Address of a node: the ids from the root down, joined by ".". The root is "". Because it is made
 * of ids and not child indexes, a path stays valid when siblings are reordered (promote, make
 * mainline) and is a good React key / Map key.
 */
export type Path = string;

export const TREE_ERROR_CODES = [
  "invalid-path",
  "illegal-move",
  "root-not-allowed",
  "invalid-value",
  "duplicate-id",
  "invalid-json",
] as const;
export type TreeErrorCode = (typeof TREE_ERROR_CODES)[number];

export interface TreeError {
  readonly code: TreeErrorCode;
  readonly message: string;
}

/** Result of an edit: the new game plus the path a UI should focus afterwards. */
export interface Edit {
  readonly game: Game;
  readonly path: Path;
}
