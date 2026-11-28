// Small helpers shared by every package's tests.
import { readFileSync } from "node:fs";

const FIXTURES = new URL("./fixtures/", import.meta.url);

/** Read a text fixture from the shared `test/fixtures/` folder. */
export function loadFixture(name: string): string {
  return readFileSync(new URL(name, FIXTURES), "utf8");
}

/**
 * Deterministic random number generator (mulberry32). The same seed always
 * yields the same sequence, so a "random" test fails the same way every run.
 * Returns floats in [0, 1) like Math.random().
 */
export function seededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
