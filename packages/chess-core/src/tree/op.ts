import type { Move } from "../move.ts";
import { err, ok, type Result } from "../result.ts";
import {
  addMove,
  addNag,
  type CommentSlot,
  deleteVariation,
  type EditResult,
  makeMainline,
  promoteVariation,
  removeNag,
  setClock,
  setComment,
  setEval,
  setHeader,
  setResult,
  setShapes,
  truncateAfter,
} from "./edit.ts";
import type { Eval, Game, GameResult, Path, Shape, TreeError } from "./types.ts";

/**
 * Every edit as plain, JSON-serialisable data. `applyOp(game, op)` is exactly the corresponding
 * function in edit.ts, so an op log can be stored, sent to a server, validated there and replayed
 * on any client. (#207 annotations, #158 sync.) `id` on addMove pins the new node's id so replays
 * and peers agree on it.
 */
export type Op =
  | { readonly type: "addMove"; readonly parent: Path; readonly move: Move; readonly id?: string }
  | { readonly type: "deleteVariation"; readonly path: Path }
  | { readonly type: "promoteVariation"; readonly path: Path }
  | { readonly type: "makeMainline"; readonly path: Path }
  | { readonly type: "truncateAfter"; readonly path: Path }
  | {
      readonly type: "setComment";
      readonly path: Path;
      readonly slot: CommentSlot;
      readonly text: string;
    }
  | { readonly type: "addNag"; readonly path: Path; readonly nag: number }
  | { readonly type: "removeNag"; readonly path: Path; readonly nag: number }
  | { readonly type: "setShapes"; readonly path: Path; readonly shapes: readonly Shape[] }
  | { readonly type: "setClock"; readonly path: Path; readonly clock: number | null }
  | { readonly type: "setEval"; readonly path: Path; readonly eval: Eval | null }
  | { readonly type: "setHeader"; readonly key: string; readonly value: string | null }
  | { readonly type: "setResult"; readonly result: GameResult };

export function applyOp(game: Game, op: Op): EditResult {
  switch (op.type) {
    case "addMove":
      return addMove(game, op.parent, op.move, op.id);
    case "deleteVariation":
      return deleteVariation(game, op.path);
    case "promoteVariation":
      return promoteVariation(game, op.path);
    case "makeMainline":
      return makeMainline(game, op.path);
    case "truncateAfter":
      return truncateAfter(game, op.path);
    case "setComment":
      return setComment(game, op.path, op.slot, op.text);
    case "addNag":
      return addNag(game, op.path, op.nag);
    case "removeNag":
      return removeNag(game, op.path, op.nag);
    case "setShapes":
      return setShapes(game, op.path, op.shapes);
    case "setClock":
      return setClock(game, op.path, op.clock);
    case "setEval":
      return setEval(game, op.path, op.eval);
    case "setHeader":
      return setHeader(game, op.key, op.value);
    case "setResult":
      return setResult(game, op.result);
    default:
      return err({ code: "invalid-value", message: "unknown op" } satisfies TreeError);
  }
}

export interface OpsError extends TreeError {
  /** Index of the op that failed; ops before it were applied in the (discarded) intermediate game. */
  readonly index: number;
}

/** Folds a list of ops; all-or-nothing, reporting the index of the first failing op. */
export function applyOps(game: Game, ops: readonly Op[]): Result<Game, OpsError> {
  let current = game;
  for (const [index, op] of ops.entries()) {
    const r = applyOp(current, op);
    if (!r.ok) return err({ ...r.error, index });
    current = r.value.game;
  }
  return ok(current);
}
