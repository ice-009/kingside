// Round-trip properties of the writer over random game trees (random.ts). Each seed builds one
// tree; a failure names its seed, and `randomTree(seededRng(seed), ...)` rebuilds it exactly.
import { describe, expect, it } from "vitest";
import { type Game, walk } from "../tree/index.ts";
import { gameContentDiff } from "./equal.ts";
import { parsePgn } from "./parser.ts";
import { randomTree, seededRng } from "./random.ts";
import { type PgnWriteOptions, writePgn } from "./writer.ts";

const SEEDS = Array.from({ length: 300 }, (_, i) => i + 1);

/** Parses text that must hold exactly one clean game. */
function readBack(text: string, seed: number): Game {
  const out = parsePgn(text);
  expect(out.diagnostics, `seed ${seed}:\n${text}`).toEqual([]);
  expect(out.games).toHaveLength(1);
  const g = out.games[0];
  if (g === undefined || !g.ok) throw new Error(`seed ${seed}: game did not parse\n${text}`);
  return g.value;
}

/** Varies the formatting by seed: width, NAG style. Content must not depend on either. */
function formatting(seed: number): PgnWriteOptions {
  const widths = [79, null, 20, 50, 120];
  return {
    maxLineLength: widths[seed % widths.length] as number | null,
    nags: seed % 2 === 0 ? "numeric" : "symbolic",
  };
}

describe("writer round trip over random trees", () => {
  it("parse(write(t)) has the content of t, for every tree PGN can represent", () => {
    for (const seed of SEEDS) {
      const tree = randomTree(seededRng(seed), { representable: true });
      const text = writePgn(tree, formatting(seed));
      const back = readBack(text, seed);
      expect(gameContentDiff(back, tree), `seed ${seed}:\n${text}`).toBeNull();
      // Same options, same bytes: the second write changes nothing.
      expect(writePgn(back, formatting(seed)), `seed ${seed}`).toBe(text);
    }
  });

  it("for any tree, parse . write is idempotent after one application", () => {
    // Without the restriction, some content has no PGN spelling (a "before" comment in the
    // middle of a line reads back as the previous move's "after" comment). The first round trip
    // may normalise it; from then on nothing may change.
    for (const seed of SEEDS) {
      const tree = randomTree(seededRng(seed), { representable: false });
      const once = readBack(writePgn(tree), seed);
      const twice = readBack(writePgn(once), seed);
      expect(gameContentDiff(twice, once), `seed ${seed}`).toBeNull();
      expect(writePgn(twice)).toBe(writePgn(once));
    }
  });

  it("stripping options remove exactly what they say", () => {
    for (const seed of SEEDS.slice(0, 100)) {
      const tree = randomTree(seededRng(seed), { representable: true });
      const nodes = (o: PgnWriteOptions) => [...walk(readBack(writePgn(tree, o), seed))];
      for (const v of nodes({ stripComments: true })) {
        expect(v.node.comments.before + v.node.comments.after).toBe("");
        expect(v.node.eval).toBeNull();
        expect(v.node.shapes).toEqual([]);
      }
      for (const v of nodes({ stripClocks: true })) expect(v.node.clock).toBeNull();
      for (const v of nodes({ stripVariations: true })) {
        expect(v.node.children.length).toBeLessThanOrEqual(1);
      }
      for (const v of nodes({ mainlineOnly: true })) {
        expect(v.node.children.length).toBeLessThanOrEqual(1);
        expect(v.node.nags).toEqual([]);
        expect(v.node.clock).toBeNull();
        expect(v.node.comments.after).toBe("");
      }
    }
  });
});
