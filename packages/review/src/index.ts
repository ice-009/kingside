import { packageName as chess_core } from "@kingside/chess-core";
import { packageName as engine } from "@kingside/engine";

/** Game review pipeline: analysis passes, move grades, accuracy, explanations. Implementation starts in #185. */
export const packageName = "@kingside/review";

/** Workspace packages this one builds on; importing them proves `workspace:*` resolution. */
export const dependsOn = [chess_core, engine] as const;
