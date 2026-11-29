import {
  Color as CoreColor,
  isCheck,
  moveToSan,
  PieceType,
  type Position,
  parseFen,
  parseUci,
  pieceAt,
  squareName,
} from "@kingside/chess-core";
import type { Color, Square } from "./types.ts";

export interface BoardState {
  /** The piece-placement field, which is all the renderer needs. */
  placement: string;
  turn: Color | undefined;
  /** King square of the side to move when it is in check. */
  check: Square | undefined;
  /** False when chess-core rejected the FEN; the board still draws what it can. */
  valid: boolean;
}

/**
 * Reads what the board needs from a FEN. Rules (who is in check, whose turn) come from
 * chess-core; this file only translates its numeric squares and colours to the UI's names.
 */
export function fenToBoardState(fen: string): BoardState {
  const fields = fen.trim().split(/\s+/);
  const placement = fields[0] ?? "";
  const parsed = parseFen(fen);
  if (!parsed.ok) {
    const turn = fields[1] === "w" ? "white" : fields[1] === "b" ? "black" : undefined;
    return { placement, turn, check: undefined, valid: false };
  }
  const position = parsed.value;
  return {
    placement,
    turn: position.turn === CoreColor.White ? "white" : "black",
    check: isCheck(position) ? kingSquare(position) : undefined,
    valid: true,
  };
}

function kingSquare(position: Position): Square | undefined {
  for (let sq = 0; sq < 64; sq++) {
    const piece = pieceAt(position.board, sq);
    if (piece?.type === PieceType.King && piece.color === position.turn) return squareName(sq);
  }
  return undefined;
}

/**
 * SAN for a move the board just reported, or "" if chess-core cannot read it (an unfinished
 * promotion, or a FEN that does not parse). Promotion choice is the dialog's job (#228).
 */
export function sanForMove(fen: string, from: Square, to: Square, promotion = ""): string {
  const parsed = parseFen(fen);
  if (!parsed.ok) return "";
  const uci = `${from}${to}${promotion}`;
  let move = parseUci(parsed.value, uci);
  if (!move.ok) move = parseUci(parsed.value, uci, { chess960: true });
  return move.ok ? moveToSan(parsed.value, move.value) : "";
}
