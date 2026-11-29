import { type Move, makeMove, type Position, parseUci } from "@kingside/chess-core";

export type PvError = {
  /** Index in `pv` of the first move that failed. */
  readonly index: number;
  readonly move: string;
  readonly message: string;
};

export type PvResult =
  | { readonly ok: true; readonly moves: Move[]; readonly positions: Position[] }
  | { readonly ok: false; readonly error: PvError; readonly moves: Move[] };

/**
 * Replays a UCI principal variation on `position`, checking each move is legal. `moves` holds the
 * valid prefix even on failure (engines can print a PV cut by a transposition-table hit, so a
 * caller may still want the prefix). `positions[i]` is the position after `moves[i]`.
 */
export function pvToMoves(position: Position, pv: readonly string[], chess960 = false): PvResult {
  const moves: Move[] = [];
  const positions: Position[] = [];
  let current = position;
  for (const [index, text] of pv.entries()) {
    const parsed = parseUci(current, text, { chess960 });
    if (!parsed.ok) {
      return { ok: false, error: { index, move: text, message: parsed.error.message }, moves };
    }
    moves.push(parsed.value);
    current = makeMove(current, parsed.value);
    positions.push(current);
  }
  return { ok: true, moves, positions };
}
