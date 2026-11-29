import { useLayoutEffect, useMemo, useRef } from "react";
import { useMediaQuery } from "../layout/useMediaQuery.ts";
import {
  type AdapterConfig,
  type BoardAdapter,
  createChessgroundAdapter,
} from "./ChessgroundAdapter.ts";
import { fenToBoardState, sanForMove } from "./fenToBoardState.ts";
import type { BoardProps } from "./types.ts";

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

/**
 * React face of the board. React owns the outer `<div>` (classes for theme, piece set,
 * size); chessground owns the inner `<div>` and everything below it. The two never touch
 * each other's nodes, which is what lets us skip React re-renders for the board itself.
 *
 * Lifecycle (learning note 0021):
 *  1. layout effect, deps `[]`: create the adapter once, destroy on unmount;
 *  2. layout effect over the derived config: one `adapter.set(...)` per real change;
 *  3. callbacks live in a ref so the adapter, created once, never calls a stale closure.
 */
export function Board(props: BoardProps) {
  const {
    fen,
    orientation,
    lastMove,
    check,
    turnColor,
    dests,
    movable = "none",
    readOnly = false,
    size = "fluid",
    animation = true,
    pieceSet,
    boardTheme,
  } = props;

  const mini = size === "mini";
  // A mini board defaults to no coordinates, but an explicit choice wins.
  const coordinates = props.coordinates ?? (mini ? "hidden" : "inside");
  const viewOnly = readOnly || mini;
  const reducedMotion = useMediaQuery(REDUCED_MOTION);
  const state = useMemo(() => fenToBoardState(fen), [fen]);

  // Destructured so the memo depends on two strings, not on a new tuple each render.
  const [lastFrom, lastTo] = lastMove ?? [];
  const config: AdapterConfig = useMemo(
    () => ({
      fen: state.placement,
      orientation,
      turnColor: turnColor ?? state.turn,
      lastMove: lastFrom && lastTo ? [lastFrom, lastTo] : undefined,
      check,
      coordinates,
      animation: animation && !reducedMotion && !mini,
      viewOnly,
      movableColor: movable === "none" ? undefined : movable,
      dests,
    }),
    [
      state,
      orientation,
      turnColor,
      lastFrom,
      lastTo,
      check,
      coordinates,
      mini,
      animation,
      reducedMotion,
      viewOnly,
      movable,
      dests,
    ],
  );

  // Always-fresh view of props for the callbacks the adapter was created with.
  const latest = useRef({ props, fen });
  latest.current = { props, fen };
  const configRef = useRef(config);
  configRef.current = config;

  const hostRef = useRef<HTMLDivElement>(null);
  const adapterRef = useRef<BoardAdapter | null>(null);

  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const adapter = createChessgroundAdapter(host, configRef.current, {
      onMove(from, to) {
        const { props: p, fen: currentFen } = latest.current;
        p.onMove?.({ from, to }, sanForMove(currentFen, from, to));
      },
      onSelect(square) {
        latest.current.props.onSquareSelect?.(square);
      },
    });
    adapterRef.current = adapter;
    return () => {
      adapter.destroy();
      adapterRef.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    adapterRef.current?.set(config);
  }, [config]);

  return (
    <div
      className={`ks-board ${pieceSet} ${boardTheme}`}
      data-size={size}
      data-coordinates={coordinates}
      data-orientation={orientation}
      data-valid={state.valid}
      role="img"
      aria-label={mini ? "Chess position" : "Chess board"}
    >
      {/* Seam for #228: the visually hidden role=grid, live region and SAN input go here. */}
      <div className="ks-board__surface" ref={hostRef} aria-hidden="true" />
    </div>
  );
}
