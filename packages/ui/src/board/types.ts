/**
 * The public `Board` contract from ADR 0004. No chessground type appears here: this file is
 * what the rest of the app (and a future second renderer) is allowed to depend on.
 */
export type Color = "white" | "black";
/** "a1".."h8". chess-core owns the stricter numeric type; the UI speaks algebraic names. */
export type Square = string;
export type PromotionPiece = "q" | "r" | "b" | "n";

export type Shape = {
  orig: Square;
  /** Omitted for a circle. */
  dest?: Square;
  brush: "green" | "red" | "blue" | "yellow";
  /** `auto` is engine/review arrows, never mixed with user-drawn ones. */
  layer?: "user" | "auto";
  opacity?: number;
};

export type BoardMove = { from: Square; to: Square; promotion?: PromotionPiece };
export type BoardCoordinates = "inside" | "outside" | "hidden";

export interface BoardProps {
  /** Any FEN, including Chess960. Only the piece-placement field is required for drawing. */
  fen: string;
  orientation: Color;
  lastMove?: readonly [Square, Square];
  /** King square in check. */
  check?: Square;
  /** Side to move; derived from the FEN when omitted. */
  turnColor?: Color;
  /** Legal moves; the board never emits a move that is not in this map. */
  dests?: ReadonlyMap<Square, readonly Square[]>;
  movable?: "none" | "white" | "black" | "both";
  readOnly?: boolean;
  /** Programmatic layer. Reserved for #231; accepted but not drawn yet. */
  shapes?: readonly Shape[];
  coordinates?: BoardCoordinates;
  /** `mini` is size-locked, has no input and no a11y grid. */
  size?: "fluid" | "mini";
  /** Forced off when the user prefers reduced motion. */
  animation?: boolean;
  /** CSS class from the piece-set stylesheet, e.g. `piece-set-cburnett`. */
  pieceSet: string;
  /** CSS class from the board tokens, e.g. `board-theme-green`. */
  boardTheme: string;
  announce?: (message: string) => void;
  onMove?: (move: BoardMove, san: string) => void;
  onShapesChange?: (shapes: readonly Shape[]) => void;
  onSquareSelect?: (square: Square | null) => void;
}
