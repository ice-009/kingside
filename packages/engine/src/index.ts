import { packageName as chess_core } from "@kingside/chess-core";

/** Platform-agnostic UCI engine interface and Stockfish adapters. Implementation starts in #78. */
export const packageName = "@kingside/engine";

/** Workspace packages this one builds on; importing them proves `workspace:*` resolution. */
export const dependsOn = [chess_core] as const;
