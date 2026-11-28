import { describe, expect, it } from "vitest";
import { loadFixture, seededRng } from "./helpers.ts";

describe("seededRng", () => {
  it("repeats the same sequence for the same seed", () => {
    const a = seededRng(42);
    const b = seededRng(42);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });

  it("differs between seeds and stays in [0, 1)", () => {
    const a = seededRng(1);
    const b = seededRng(2);
    expect(a()).not.toBe(b());
    const r = seededRng(7);
    for (let i = 0; i < 1000; i++) {
      const v = r();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});

describe("loadFixture", () => {
  it("reads a file from test/fixtures", () => {
    expect(loadFixture("sample.pgn")).toContain("[Event");
  });
});
