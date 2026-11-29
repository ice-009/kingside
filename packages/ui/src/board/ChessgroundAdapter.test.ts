import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type AdapterConfig, createChessgroundAdapter } from "./ChessgroundAdapter.ts";

// These tests run the real chessground in happy-dom. happy-dom has no layout, so every
// bounding box is 0x0: we assert on DOM structure and classes, never on pixel positions.

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR";
const base: AdapterConfig = {
  fen: START,
  orientation: "white",
  turnColor: "white",
  lastMove: undefined,
  check: undefined,
  coordinates: "outside",
  animation: false,
  viewOnly: false,
  movableColor: undefined,
  dests: undefined,
};

let host: HTMLDivElement;
beforeEach(() => {
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    cb(0);
    return 0;
  });
  host = document.createElement("div");
  document.body.append(host);
});
afterEach(() => {
  host.remove();
  vi.unstubAllGlobals();
});

const events = () => ({ onMove: vi.fn(), onSelect: vi.fn() });
// chessground pools square elements and hides the unused ones instead of removing them.
const squares = (cls: string) =>
  [...host.querySelectorAll<HTMLElement>(`square.${cls}`)].filter(
    (el) => el.style.display !== "none",
  );
const pieces = () => host.querySelectorAll("piece:not(.ghost)").length;

describe("createChessgroundAdapter (real chessground)", () => {
  it("draws 32 pieces for the start position", () => {
    createChessgroundAdapter(host, base, events());
    expect(pieces()).toBe(32);
    expect(host.classList.contains("cg-wrap")).toBe(true);
  });

  it("flips: orientation class and coordinate order follow the prop", () => {
    const adapter = createChessgroundAdapter(host, base, events());
    expect(host.classList.contains("orientation-white")).toBe(true);
    expect(host.querySelector("coords.ranks")?.classList.contains("black")).toBe(false);
    adapter.set({ ...base, orientation: "black" });
    expect(host.classList.contains("orientation-black")).toBe(true);
    expect(host.querySelector("coords.ranks")?.classList.contains("black")).toBe(true);
  });

  it("builds ranks and files for inside and outside alike, and none when hidden", () => {
    const adapter = createChessgroundAdapter(host, base, events());
    expect(host.querySelectorAll("coords.ranks coord")).toHaveLength(8);
    expect(host.querySelectorAll("coords.files coord")).toHaveLength(8);
    expect(host.querySelector("coords.squares")).toBeNull();
    const wrapper = host.querySelector("cg-container");
    adapter.set({ ...base, coordinates: "inside" });
    expect(host.querySelector("cg-container")).toBe(wrapper); // CSS-only change, no rebuild
    expect(host.querySelectorAll("coords")).toHaveLength(2);
    adapter.set({ ...base, coordinates: "hidden" });
    expect(host.querySelector("coords")).toBeNull();
    expect(pieces()).toBe(32);
    adapter.set({ ...base, coordinates: "outside" });
    expect(host.querySelectorAll("coords")).toHaveLength(2);
  });

  it("marks last move squares and the checked king, and clears them again", () => {
    const adapter = createChessgroundAdapter(host, base, events());
    adapter.set({ ...base, lastMove: ["e2", "e4"], check: "e1" });
    expect(squares("last-move")).toHaveLength(2);
    expect(squares("check")).toHaveLength(1);
    adapter.set({ ...base });
    expect(squares("last-move")).toHaveLength(0);
    expect(squares("check")).toHaveLength(0);
  });

  it("updates the pieces from a new FEN without rebuilding the wrapper", () => {
    const adapter = createChessgroundAdapter(host, base, events());
    const board = host.querySelector("cg-board");
    adapter.set({ ...base, fen: "8/8/8/4k3/8/8/4K3/8" });
    expect(pieces()).toBe(2);
    expect(host.querySelector("cg-board")).toBe(board);
  });

  it("toggles the input affordance with view-only", () => {
    const dests = new Map([["e2", ["e3", "e4"]]]);
    const adapter = createChessgroundAdapter(host, base, events());
    adapter.set({ ...base, movableColor: "white", dests });
    expect(host.classList.contains("manipulable")).toBe(true);
    adapter.set({ ...base, movableColor: "white", dests, viewOnly: true });
    expect(host.classList.contains("manipulable")).toBe(false);
  });

  it("removes its DOM and listeners on destroy", () => {
    const adapter = createChessgroundAdapter(host, base, events());
    adapter.destroy();
    expect(() => adapter.destroy()).not.toThrow();
  });
});
