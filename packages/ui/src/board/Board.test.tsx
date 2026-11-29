import { cleanup, render } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Board } from "./Board.tsx";
import type { AdapterConfig, AdapterEvents } from "./ChessgroundAdapter.ts";
import type { BoardProps } from "./types.ts";

// Mocked at the adapter boundary (ADR 0004). These tests are about the React side of the
// seam: when the adapter is created, what it is told, and when it is destroyed. The real
// chessground is exercised against happy-dom in ChessgroundAdapter.test.ts.
const adapter = vi.hoisted(() => ({
  create: vi.fn(),
  set: vi.fn(),
  destroy: vi.fn(),
}));
vi.mock("./ChessgroundAdapter.ts", () => ({
  createChessgroundAdapter: (el: HTMLElement, config: AdapterConfig, events: AdapterEvents) => {
    adapter.create(el, config, events);
    return { set: adapter.set, destroy: adapter.destroy };
  },
}));

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const base: BoardProps = {
  fen: START,
  orientation: "white",
  pieceSet: "piece-set-cburnett",
  boardTheme: "board-theme-green",
};

const lastSet = () => adapter.set.mock.calls.at(-1)?.[0] as AdapterConfig;
const lastEvents = () => adapter.create.mock.calls.at(-1)?.[2] as AdapterEvents;

function setReducedMotion(reduce: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: reduce && query.includes("prefers-reduced-motion"),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}

beforeEach(() => {
  vi.clearAllMocks();
  setReducedMotion(false);
});
afterEach(cleanup);

describe("rendering", () => {
  it("renders a labelled wrapper with the piece set and theme classes, and a hidden surface", () => {
    const { container } = render(<Board {...base} boardTheme="board-theme-blue" />);
    const root = container.firstElementChild as HTMLElement;
    expect(root.classList.contains("ks-board")).toBe(true);
    expect(root.classList.contains("piece-set-cburnett")).toBe(true);
    expect(root.classList.contains("board-theme-blue")).toBe(true);
    expect(root.getAttribute("role")).toBe("img");
    expect(root.getAttribute("aria-label")).toBe("Chess board");
    expect(root.querySelector(".ks-board__surface")?.getAttribute("aria-hidden")).toBe("true");
    expect(adapter.create.mock.calls[0]?.[0]).toBe(root.querySelector(".ks-board__surface"));
  });

  it("gives the adapter the piece placement and the side to move from the FEN", () => {
    render(<Board {...base} />);
    expect(lastSet()).toMatchObject({
      fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR",
      turnColor: "white",
    });
    expect(adapter.create.mock.calls[0]?.[1]).toMatchObject({ orientation: "white" });
  });

  it("draws an arbitrary or Chess960 FEN, and a FEN chess-core rejects, without throwing", () => {
    const { container } = render(
      <Board {...base} fen="bqnb1rkr/pp3ppp/3ppn2/2p5/5P2/P2P4/NPP1P1PP/BQ1BNRKR w HFhf - 2 9" />,
    );
    expect(container.firstElementChild?.getAttribute("data-valid")).toBe("true");
    render(<Board {...base} fen="8/8/8/4k3/8/8/4K3/8" />);
    expect(lastSet().fen).toBe("8/8/8/4k3/8/8/4K3/8");
  });

  it("an explicit turnColor wins over the FEN", () => {
    render(<Board {...base} turnColor="black" />);
    expect(lastSet().turnColor).toBe("black");
  });
});

describe("orientation, coordinates, highlights", () => {
  it("flips by telling the adapter, not by re-creating it", () => {
    const { rerender, container } = render(<Board {...base} />);
    rerender(<Board {...base} orientation="black" />);
    expect(lastSet().orientation).toBe("black");
    expect(container.firstElementChild?.getAttribute("data-orientation")).toBe("black");
    expect(adapter.create).toHaveBeenCalledTimes(1);
  });

  it.each(["inside", "outside", "hidden"] as const)("passes the %s coordinates option", (mode) => {
    const { container } = render(<Board {...base} coordinates={mode} />);
    expect(lastSet().coordinates).toBe(mode);
    expect(container.firstElementChild?.getAttribute("data-coordinates")).toBe(mode);
  });

  it("defaults to inside coordinates for a fluid board and hidden for a mini one", () => {
    render(<Board {...base} />);
    expect(lastSet().coordinates).toBe("inside");
    render(<Board {...base} size="mini" />);
    expect(lastSet().coordinates).toBe("hidden");
    render(<Board {...base} size="mini" coordinates="outside" />);
    expect(lastSet().coordinates).toBe("outside");
  });

  it("passes the last move and the check square, and clears them", () => {
    const { rerender } = render(<Board {...base} lastMove={["e2", "e4"]} check="e8" />);
    expect(lastSet()).toMatchObject({ lastMove: ["e2", "e4"], check: "e8" });
    rerender(<Board {...base} />);
    expect(lastSet().lastMove).toBeUndefined();
    expect(lastSet().check).toBeUndefined();
  });
});

describe("prop diffing and lifecycle", () => {
  it("creates the adapter once and updates it through set()", () => {
    const { rerender } = render(<Board {...base} />);
    rerender(<Board {...base} fen="rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1" />);
    rerender(<Board {...base} lastMove={["e2", "e4"]} />);
    expect(adapter.create).toHaveBeenCalledTimes(1);
    expect(adapter.destroy).not.toHaveBeenCalled();
    expect(lastSet().lastMove).toEqual(["e2", "e4"]);
  });

  it("does not call set() again when a re-render changes nothing", () => {
    const { rerender } = render(<Board {...base} lastMove={["e2", "e4"]} />);
    const calls = adapter.set.mock.calls.length;
    // a fresh tuple and a fresh object with equal contents, as a parent re-render produces
    rerender(<Board {...base} lastMove={["e2", "e4"]} />);
    expect(adapter.set).toHaveBeenCalledTimes(calls);
  });

  it("destroys the adapter on unmount", () => {
    const { unmount } = render(<Board {...base} />);
    unmount();
    expect(adapter.destroy).toHaveBeenCalledTimes(1);
  });

  it("survives React StrictMode's mount, unmount, mount: two creates, one live instance", () => {
    render(
      <StrictMode>
        <Board {...base} />
      </StrictMode>,
    );
    expect(adapter.create).toHaveBeenCalledTimes(2);
    expect(adapter.destroy).toHaveBeenCalledTimes(1);
  });
});

describe("animation and reduced motion", () => {
  it("animates by default and honours animation={false}", () => {
    render(<Board {...base} />);
    expect(lastSet().animation).toBe(true);
    render(<Board {...base} animation={false} />);
    expect(lastSet().animation).toBe(false);
  });

  it("forces animation off when the user prefers reduced motion", () => {
    setReducedMotion(true);
    render(<Board {...base} animation />);
    expect(lastSet().animation).toBe(false);
  });
});

describe("input wiring", () => {
  const dests = new Map([["e2", ["e3", "e4"]]]);

  it("is view-only when read-only or mini, otherwise movable for the chosen colour", () => {
    render(<Board {...base} movable="white" dests={dests} />);
    expect(lastSet()).toMatchObject({ viewOnly: false, movableColor: "white", dests });
    render(<Board {...base} movable="white" readOnly />);
    expect(lastSet().viewOnly).toBe(true);
    render(<Board {...base} movable="both" size="mini" />);
    expect(lastSet().viewOnly).toBe(true);
    render(<Board {...base} />);
    expect(lastSet().movableColor).toBeUndefined();
  });

  it("emits onMove with the SAN computed by chess-core", () => {
    const onMove = vi.fn();
    render(<Board {...base} movable="white" onMove={onMove} />);
    lastEvents().onMove("g1", "f3");
    expect(onMove).toHaveBeenCalledWith({ from: "g1", to: "f3" }, "Nf3");
  });

  it("never calls a stale callback or computes SAN from a stale FEN", () => {
    const first = vi.fn();
    const second = vi.fn();
    const afterE4 = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";
    const { rerender } = render(<Board {...base} onMove={first} />);
    const events = lastEvents(); // captured once, when the adapter was created
    rerender(<Board {...base} fen={afterE4} onMove={second} />);
    events.onMove("e7", "e5");
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith({ from: "e7", to: "e5" }, "e5");
  });

  it("forwards square selection", () => {
    const onSquareSelect = vi.fn();
    render(<Board {...base} onSquareSelect={onSquareSelect} />);
    lastEvents().onSelect("e2");
    expect(onSquareSelect).toHaveBeenCalledWith("e2");
  });
});
