import { legalMoves, moveToUci, parseFen, startingPosition } from "@kingside/chess-core";
import { describe, expect, it } from "vitest";
import { EngineError } from "../errors.ts";
import { pvToMoves } from "../pv.ts";
import type { Analysis, AnalysisInfo, Engine } from "../types.ts";
import { newAbortController } from "./env.ts";

const START = startingPosition();
const START_MOVES = new Set(legalMoves(START).map((m) => moveToUci(m)));

async function collect(analysis: Analysis): Promise<AnalysisInfo[]> {
  const infos: AnalysisInfo[] = [];
  for await (const info of analysis) infos.push(info);
  return infos;
}

/**
 * The behaviour every `Engine` backend must have, whatever the transport. Call it from a test
 * file with a factory that returns a fresh, un-initialised engine; each test gets its own and
 * quits it afterwards. It uses only depth-limited and infinite searches from the start position,
 * so it also runs against real Stockfish.
 */
export function runEngineContract(
  name: string,
  factory: () => Engine | Promise<Engine>,
  options: { timeoutMs?: number } = {},
): void {
  const timeout = options.timeoutMs ?? 30_000;
  const withEngine = (body: (engine: Engine) => Promise<void>) => async () => {
    const engine = await factory();
    try {
      await body(engine);
    } finally {
      await engine.quit();
    }
  };
  const ready = (body: (engine: Engine) => Promise<void>) =>
    withEngine(async (engine) => {
      await engine.init();
      await body(engine);
    });

  describe(`Engine contract: ${name}`, () => {
    it(
      "reports capabilities after init, and not before",
      withEngine(async (engine) => {
        expect(engine.capabilities).toBeNull();
        const caps = await engine.init();
        expect(engine.capabilities).toBe(caps);
        expect(caps.name.length).toBeGreaterThan(0);
        expect(caps.maxMultiPv).toBeGreaterThanOrEqual(1);
        expect(await engine.init()).toBe(caps);
      }),
      timeout,
    );

    it(
      "rejects use before init with not-ready",
      withEngine(async (engine) => {
        const analysis = engine.analyse({ position: START, limits: { depth: 1 } });
        await expect(analysis.result).rejects.toMatchObject({ code: "not-ready" });
      }),
      timeout,
    );

    it(
      "rejects unknown and out-of-range options",
      ready(async (engine) => {
        await expect(engine.setOption("NoSuchOption", 1)).rejects.toMatchObject({
          code: "unknown-option",
        });
        await expect(engine.setOption("Threads", 0)).rejects.toMatchObject({
          code: "invalid-option",
        });
        await expect(engine.setOption("Hash", 16)).resolves.toBeUndefined();
        await engine.newGame();
      }),
      timeout,
    );

    it(
      "streams infos then ends with a legal best move at the depth limit",
      ready(async (engine) => {
        const analysis = engine.analyse({ position: START, limits: { depth: 6 } });
        const infos = await collect(analysis);
        const result = await analysis.result;
        expect(infos.length).toBeGreaterThan(0);
        expect(result.cancelled).toBe(false);
        expect(START_MOVES.has(result.bestMove as string)).toBe(true);
        expect(result.lines.length).toBe(1);
        expect(result.lines[0]?.depth).toBeGreaterThanOrEqual(1);
        const pv = result.lines[0]?.pv ?? [];
        expect(pvToMoves(START, pv).ok).toBe(true);
      }),
      timeout,
    );

    it(
      "reports MultiPV lines ordered by multipv with distinct first moves",
      ready(async (engine) => {
        const analysis = engine.analyse({ position: START, limits: { depth: 6 }, multiPv: 3 });
        const result = await analysis.result;
        expect(result.lines.map((l) => l.multipv)).toEqual([1, 2, 3]);
        const firsts = result.lines.map((l) => l.pv[0]);
        expect(new Set(firsts).size).toBe(3);
        expect(result.bestMove).toBe(result.lines[0]?.pv[0]);
      }),
      timeout,
    );

    it(
      "restricts the root to searchMoves",
      ready(async (engine) => {
        const only = legalMoves(START).filter((m) => moveToUci(m) === "a2a3");
        const result = await engine.analyse({
          position: START,
          limits: { depth: 4 },
          searchMoves: only,
        }).result;
        expect(result.bestMove).toBe("a2a3");
      }),
      timeout,
    );

    it(
      "reports no best move when the side to move has no legal move",
      ready(async (engine) => {
        const stalemate = parseFen("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1");
        if (!stalemate.ok) throw new Error("fixture FEN must parse");
        const result = await engine.analyse({ position: stalemate.value, limits: { depth: 3 } })
          .result;
        expect(result.bestMove).toBeNull();
      }),
      timeout,
    );

    it(
      "cancel() mid-search resolves with best-so-far and flags cancelled",
      ready(async (engine) => {
        const analysis = engine.analyse({ position: START, limits: {} });
        const iterator = analysis[Symbol.asyncIterator]();
        const first = await iterator.next();
        expect(first.done).toBe(false);
        const result = await analysis.cancel();
        expect(result.cancelled).toBe(true);
        expect(result.lines.length).toBeGreaterThanOrEqual(1);
        expect(START_MOVES.has(result.bestMove as string)).toBe(true);
        expect(await analysis.cancel()).toBe(result);
      }),
      timeout,
    );

    it(
      "a search after a cancel is unaffected by the cancelled one",
      ready(async (engine) => {
        const first = engine.analyse({ position: START, limits: {} });
        await first[Symbol.asyncIterator]().next();
        const cancelled = first.cancel();
        const second = engine.analyse({ position: START, limits: { depth: 5 } });
        const [a, b] = await Promise.all([cancelled, second.result]);
        expect(a.cancelled).toBe(true);
        expect(b.cancelled).toBe(false);
        expect(Math.max(...b.lines.map((l) => l.depth))).toBeGreaterThanOrEqual(5);
      }),
      timeout,
    );

    it(
      "an already-aborted signal yields a cancelled empty result without searching",
      ready(async (engine) => {
        const controller = newAbortController();
        controller.abort();
        const result = await engine.analyse({
          position: START,
          limits: { depth: 5 },
          signal: controller.signal,
        }).result;
        expect(result).toMatchObject({ cancelled: true, bestMove: null, lines: [] });
      }),
      timeout,
    );

    it(
      "aborting the signal mid-search stops it",
      ready(async (engine) => {
        const controller = newAbortController();
        const analysis = engine.analyse({
          position: START,
          limits: {},
          signal: controller.signal,
        });
        await analysis[Symbol.asyncIterator]().next();
        controller.abort();
        const result = await analysis.result;
        expect(result.cancelled).toBe(true);
      }),
      timeout,
    );

    it(
      "stop() ends the running search and leaves the engine usable",
      ready(async (engine) => {
        const running = engine.analyse({ position: START, limits: {} });
        await running[Symbol.asyncIterator]().next();
        await engine.stop();
        expect((await running.result).cancelled).toBe(true);
        const next = await engine.analyse({ position: START, limits: { depth: 3 } }).result;
        expect(next.cancelled).toBe(false);
      }),
      timeout,
    );

    it(
      "rejects invalid limits and multiPv with invalid-argument",
      ready(async (engine) => {
        await expect(
          engine.analyse({ position: START, limits: { depth: 0 } }).result,
        ).rejects.toBeInstanceOf(EngineError);
        await expect(
          engine.analyse({ position: START, limits: { depth: 2 }, multiPv: 0 }).result,
        ).rejects.toMatchObject({ code: "invalid-argument" });
      }),
      timeout,
    );

    it(
      "quit() is idempotent and later calls fail with closed",
      async () => {
        const engine = await factory();
        await engine.init();
        await engine.quit();
        await engine.quit();
        await expect(engine.setOption("Hash", 16)).rejects.toMatchObject({ code: "closed" });
      },
      timeout,
    );
  });
}
