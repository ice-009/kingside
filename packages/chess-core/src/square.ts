import type { Coord, Square } from "./types.ts";

export const FILE_NAMES = "abcdefgh";

export function squareOf(file: Coord, rank: Coord): Square {
  return rank * 8 + file;
}

export function fileOf(square: Square): Coord {
  return square & 7;
}

export function rankOf(square: Square): Coord {
  return square >> 3;
}

export function isSquare(value: number): boolean {
  return Number.isInteger(value) && value >= 0 && value < 64;
}

/** `squareName(28) === "e4"`. Caller guarantees 0..63. */
export function squareName(square: Square): string {
  return `${FILE_NAMES[fileOf(square)]}${rankOf(square) + 1}`;
}

/** `squareFromName("e4") === 28`; null for anything that is not exactly a1..h8. */
export function squareFromName(name: string): Square | null {
  if (name.length !== 2) return null;
  const file = FILE_NAMES.indexOf(name[0] ?? "");
  const rank = (name.codePointAt(1) ?? 0) - 49; // "1" is 49
  if (file < 0 || rank < 0 || rank > 7) return null;
  return squareOf(file, rank);
}
