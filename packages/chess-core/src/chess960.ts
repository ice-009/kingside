import { backRankPosition, type Position } from "./position.ts";
import { PieceType } from "./types.ts";

// Placement of the two knights among the five squares left after bishops and queen, indexed 0..9.
const KNIGHT_PAIRS = [
  [0, 1],
  [0, 2],
  [0, 3],
  [0, 4],
  [1, 2],
  [1, 3],
  [1, 4],
  [2, 3],
  [2, 4],
  [3, 4],
] as const;

/**
 * Chess960 start position by Scharnagl number (0..959); 518 is the standard start. Decoding:
 * n mod 4 picks the light-square bishop, then (n/4) mod 4 the dark-square bishop, then
 * (n/16) mod 6 the queen among the 6 free squares, then n/96 picks the knight pair among the
 * remaining 5; the last three free squares get rook, king, rook (king always between rooks).
 * Returns null when `index` is not an integer in 0..959.
 */
export function chess960Position(index: number): Position | null {
  if (!Number.isInteger(index) || index < 0 || index > 959) return null;
  const slots: (PieceType | null)[] = new Array(8).fill(null);
  const free = (): number[] => slots.flatMap((s, f) => (s === null ? [f] : []));
  let n = index;
  slots[[1, 3, 5, 7][n % 4] as number] = PieceType.Bishop;
  n = Math.floor(n / 4);
  slots[[0, 2, 4, 6][n % 4] as number] = PieceType.Bishop;
  n = Math.floor(n / 4);
  slots[free()[n % 6] as number] = PieceType.Queen;
  const [a, b] = KNIGHT_PAIRS[Math.floor(n / 6)] as readonly [number, number];
  const five = free();
  slots[five[a] as number] = PieceType.Knight;
  slots[five[b] as number] = PieceType.Knight;
  const [r1, k, r2] = free() as [number, number, number];
  slots[r1] = PieceType.Rook;
  slots[k] = PieceType.King;
  slots[r2] = PieceType.Rook;
  return backRankPosition(slots as PieceType[], [r1, r2]);
}
