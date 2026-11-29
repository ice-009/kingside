import { Chessground } from "@lichess-org/chessground";
import type { Api } from "@lichess-org/chessground/api";
import type { Config } from "@lichess-org/chessground/config";
import type { Key } from "@lichess-org/chessground/types";
import type { BoardCoordinates, Color, Square } from "./types.ts";

/**
 * The adapter boundary (ADR 0004). `Board.tsx` talks to this file and nothing else imports
 * `@lichess-org/chessground`, so replacing the renderer means writing a second file with
 * the same three functions' worth of surface: create, set, destroy.
 *
 * Everything here is plain data in, plain callbacks out: no chessground type is exported.
 */
export interface AdapterConfig {
  /** Piece-placement field of a FEN. */
  fen: string;
  orientation: Color;
  turnColor: Color | undefined;
  lastMove: readonly [Square, Square] | undefined;
  check: Square | undefined;
  coordinates: BoardCoordinates;
  animation: boolean;
  /** No input of any kind (read-only and mini boards). */
  viewOnly: boolean;
  movableColor: Color | "both" | undefined;
  dests: ReadonlyMap<Square, readonly Square[]> | undefined;
}

export interface AdapterEvents {
  onMove(from: Square, to: Square): void;
  onSelect(square: Square | null): void;
}

export interface BoardAdapter {
  set(config: AdapterConfig): void;
  destroy(): void;
}

export type CreateBoardAdapter = (
  element: HTMLElement,
  config: AdapterConfig,
  events: AdapterEvents,
) => BoardAdapter;

const ANIMATION_MS = 200;

function toChessgroundConfig(c: AdapterConfig): Config {
  const dests = new Map<Key, Key[]>();
  if (c.dests && !c.viewOnly) {
    for (const [from, tos] of c.dests) dests.set(from as Key, [...tos] as Key[]);
  }
  // chessground clears a setting only when its key is present with `undefined`, which its
  // own types forbid under exactOptionalPropertyTypes; hence the cast.
  return {
    fen: c.fen,
    orientation: c.orientation,
    turnColor: c.turnColor,
    // Keys present with `undefined` matter: chessground only clears these when the key exists.
    lastMove: c.lastMove ? ([...c.lastMove] as Key[]) : undefined,
    check: false,
    viewOnly: c.viewOnly,
    coordinates: c.coordinates !== "hidden",
    // "inside" and "outside" are the same DOM (ranks + files); board.css places them. We never
    // use chessground's coordinatesOnSquares mode, which labels all 64 squares.
    coordinatesOnSquares: false,
    animation: { enabled: c.animation, duration: ANIMATION_MS },
    // Highlight the exact king square we were told about, not "the side to move's king".
    highlight: {
      lastMove: true,
      check: false,
      custom: new Map(c.check ? [[c.check as Key, "check"]] : []),
    },
    movable: {
      free: false,
      color: c.viewOnly ? undefined : c.movableColor,
      dests,
      showDests: true,
    },
    premovable: { enabled: false },
    draggable: { enabled: !c.viewOnly },
    selectable: { enabled: !c.viewOnly },
    drawable: { enabled: false },
  } as Config;
}

export const createChessgroundAdapter: CreateBoardAdapter = (element, config, events) => {
  const api: Api = Chessground(element, {
    ...toChessgroundConfig(config),
    movable: {
      ...toChessgroundConfig(config).movable,
      events: { after: (orig, dest) => events.onMove(orig, dest) },
    },
    events: { select: (key) => events.onSelect(key) },
  });
  let coordinatesShown = config.coordinates !== "hidden";
  let viewOnly = config.viewOnly;
  return {
    set(next) {
      api.set(toChessgroundConfig(next));
      // Whether coordinates exist, and the `manipulable` class, are part of the wrapper DOM
      // chessground builds once; a change to either needs a rebuild of the wrapper (pieces
      // are redrawn, not lost). Inside vs outside is CSS only.
      if ((next.coordinates !== "hidden") !== coordinatesShown || next.viewOnly !== viewOnly) {
        coordinatesShown = next.coordinates !== "hidden";
        viewOnly = next.viewOnly;
        api.redrawAll();
      }
    },
    destroy() {
      api.destroy();
    },
  };
};
