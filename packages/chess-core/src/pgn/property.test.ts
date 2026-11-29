// Property tests: instead of hand-picking inputs, generate thousands and check what must always
// hold. Seeds are fixed so a failure reproduces; the failing seed is in the test name/message.
import { describe, expect, it } from "vitest";
import type { Move } from "../move.ts";
import { movesEqual } from "../move.ts";
import { legalMoves, makeMove } from "../movegen.ts";
import { moveToSan } from "../notation.ts";
import { type Position, startingPosition } from "../position.ts";
import { mainline, toJSON } from "../tree/index.ts";
import { PgnReader, parsePgn } from "./parser.ts";

interface Generated {
  readonly moves: readonly Move[];
  readonly sans: readonly string[];
}

function randomGame(rand: () => number, maxPlies: number): Generated {
  let pos: Position = startingPosition();
  const moves: Move[] = [];
  const sans: string[] = [];
  const plies = Math.floor(rand() * maxPlies);
  for (let i = 0; i < plies; i++) {
    const legal = legalMoves(pos);
    if (legal.length === 0) break;
    const m = legal[Math.floor(rand() * legal.length)] as Move;
    sans.push(moveToSan(pos, m));
    moves.push(m);
    pos = makeMove(pos, m);
  }
  return { moves, sans };
}

function toPgn(g: Generated, result: string, style: number): string {
  let out = `[Event "Random"]\n[Result "${result}"]\n\n`;
  g.sans.forEach((san, i) => {
    if (i % 2 === 0) out += `${i / 2 + 1}.${style === 0 ? " " : ""}`;
    out += `${san}${style === 2 && i % 7 === 0 ? " {c [%clk 0:01:00]}" : ""} `;
    if (style === 1 && i % 10 === 9) out += "\n";
  });
  return `${out}${result}\n`;
}

/** Deterministic PRNG (mulberry32): a failure reproduces from its seed. */
function seededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("PGN round trip over random games", () => {
  it("parses a plain serialisation back to the same mainline", () => {
    const rand = seededRng(20260328);
    for (let n = 0; n < 150; n++) {
      const g = randomGame(rand, 160);
      const result = ["1-0", "0-1", "1/2-1/2", "*"][n % 4] as string;
      const out = parsePgn(toPgn(g, result, n % 3));
      expect(out.diagnostics, `game ${n}`).toEqual([]);
      const parsed = out.games[0];
      expect(parsed?.ok, `game ${n}`).toBe(true);
      if (parsed === undefined || !parsed.ok) return;
      const line = [...mainline(parsed.value)].slice(1).map((v) => v.node.move);
      expect(line.length).toBe(g.moves.length);
      for (const [i, m] of line.entries()) {
        expect(movesEqual(m as Move, g.moves[i] as Move), `game ${n} ply ${i}`).toBe(true);
      }
      expect(parsed.value.result).toBe(result);
    }
  });

  it("gives the same games whatever the chunking", () => {
    const rand = seededRng(7);
    const text = Array.from({ length: 12 }, (_, i) => toPgn(randomGame(rand, 80), "*", i % 3)).join(
      "\n",
    );
    const whole = parsePgn(text);
    for (const size of [1, 13, 100, 4096]) {
      const reader = new PgnReader();
      for (let i = 0; i < text.length; i += size) reader.feed(text.slice(i, i + size));
      reader.finish();
      const games = [];
      for (let g = reader.nextGame(); g !== null; g = reader.nextGame()) games.push(g.result);
      expect(games.length).toBe(whole.games.length);
      games.forEach((g, i) => {
        const w = whole.games[i];
        expect(g.ok && w?.ok ? toJSON(g.value) : null, `size ${size} game ${i}`).toEqual(
          w?.ok ? toJSON(w.value) : null,
        );
      });
    }
  });
});

describe("fuzzing: damaged input never throws and never loses the other games", () => {
  const rand = seededRng(99);
  const alphabet = [
    "{",
    "}",
    "(",
    ")",
    "[",
    "]",
    '"',
    "\\",
    ";",
    "$",
    "!",
    "?",
    "%",
    "<",
    ">",
    "\n",
    "\r",
    " ",
    ".",
    "*",
    "1",
    "0",
    "-",
    "/",
    "e",
    "4",
    "N",
    "x",
    "#",
    "=",
    "O",
    "﻿",
    "é",
  ];

  it("survives random character garbage", () => {
    for (let n = 0; n < 300; n++) {
      let s = "";
      const len = Math.floor(rand() * 300);
      for (let i = 0; i < len; i++) s += alphabet[Math.floor(rand() * alphabet.length)];
      const out = parsePgn(s);
      for (const d of out.diagnostics) {
        expect(d.line).toBeGreaterThanOrEqual(1);
        expect(d.column).toBeGreaterThanOrEqual(1);
      }
    }
  });

  it("survives mutated real games and still reads an untouched game after them", () => {
    const good = toPgn({ moves: [], sans: ["e4", "e5", "Nf3", "Nc6"] }, "*", 0);
    for (let n = 0; n < 300; n++) {
      const g = randomGame(rand, 60);
      const chars = [...toPgn(g, "1-0", n % 3)];
      for (let k = 0; k < 1 + Math.floor(rand() * 5); k++) {
        const at = Math.floor(rand() * chars.length);
        const op = Math.floor(rand() * 3);
        if (op === 0) chars.splice(at, 1);
        else if (op === 1)
          chars.splice(at, 0, alphabet[Math.floor(rand() * alphabet.length)] as string);
        else chars[at] = alphabet[Math.floor(rand() * alphabet.length)] as string;
      }
      // a blank line and a fresh [Event] tag is how real files separate games
      const out = parsePgn(`${chars.join("")}\n\n${good}`);
      const last = out.games[out.games.length - 1];
      expect(last?.ok, `mutation ${n}`).toBe(true);
      if (last?.ok) expect([...mainline(last.value)]).toHaveLength(5);
    }
  });
});
