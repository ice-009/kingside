import { legalMoves, moveToUci, parseFen, startingPosition } from "@kingside/chess-core";
import { describe, expect, it } from "vitest";
import { EngineError } from "./errors.ts";
import { LINES, STOCKFISH_HANDSHAKE, STOCKFISH_SEARCH } from "./fixtures/stockfish-output.ts";
import { newAbortController, tick } from "./testing/env.ts";
import { FakeEngine, ScriptedTransport } from "./testing/index.ts";
import { MAX_BUFFERED_INFOS } from "./types.ts";
import { UciEngine } from "./uci-engine.ts";

const START = startingPosition();

/** A scripted Stockfish: real handshake, isready, and the given reply to `go`. */
function scripted(goReply: readonly string[] = [], extra?: (t: ScriptedTransport) => void) {
  const transport = new ScriptedTransport()
    .on("uci", STOCKFISH_HANDSHAKE, 1)
    .on("isready", ["readyok"])
    .on(/^go /, goReply);
  extra?.(transport);
  return { transport, engine: new UciEngine(transport, { stopTimeoutMs: 50, fenceTimeoutMs: 50 }) };
}

describe("handshake", () => {
  it("derives capabilities from the real Stockfish option list", async () => {
    const { engine, transport } = scripted();
    const caps = await engine.init();
    expect(caps).toMatchObject({
      name: "Stockfish 17",
      maxThreads: 1024,
      maxHashMb: 33554432,
      maxMultiPv: 256,
      chess960: true,
      showWdl: true,
      nnue: true,
    });
    expect(transport.sent).toEqual(["uci", "isready"]);
  });

  it("reports a bare engine as single-threaded with no hash or multipv", async () => {
    const transport = new ScriptedTransport().withHandshake();
    const caps = await new UciEngine(transport).init();
    expect(caps).toMatchObject({
      maxThreads: 1,
      maxHashMb: 0,
      maxMultiPv: 1,
      chess960: false,
      nnue: false,
      showWdl: false,
    });
  });

  it("times out when the engine never says uciok", async () => {
    const engine = new FakeEngine({ silent: true });
    await expect(engine.init({ timeoutMs: 20 })).rejects.toMatchObject({ code: "timeout" });
  });

  it("times out when readyok never comes", async () => {
    const transport = new ScriptedTransport().on("uci", ["id name X", "uciok"]);
    await expect(new UciEngine(transport).init({ timeoutMs: 20 })).rejects.toThrow(/readyok/);
  });

  it("can be retried after a timeout", async () => {
    const transport = new ScriptedTransport().on("uci", ["id name X", "uciok"], 1);
    const engine = new UciEngine(transport);
    await expect(engine.init({ timeoutMs: 10 })).rejects.toMatchObject({ code: "timeout" });
    transport.on("uci", ["id name X", "uciok"]).on("isready", ["readyok"]);
    await expect(engine.init()).resolves.toMatchObject({ name: "X" });
  });

  it("aborts the handshake through the signal", async () => {
    const controller = newAbortController();
    const engine = new FakeEngine({ silent: true });
    const pending = engine.init({ signal: controller.signal, timeoutMs: 5000 });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ code: "aborted" });
    await expect(engine.init({ signal: controller.signal })).rejects.toMatchObject({
      code: "aborted",
    });
  });

  it("fails with closed when the transport dies during the handshake", async () => {
    const transport = new ScriptedTransport();
    const engine = new UciEngine(transport);
    const pending = engine.init({ timeoutMs: 5000 });
    transport.crash(new Error("boom"));
    await expect(pending).rejects.toMatchObject({ code: "closed" });
    await expect(engine.init()).rejects.toMatchObject({ code: "closed" });
  });

  it("ignores noise and unknown lines during the handshake", async () => {
    const transport = new ScriptedTransport()
      .on("uci", ["Stockfish 17 by the Stockfish developers", "id name X", "wat", "uciok"])
      .on("isready", ["readyok"]);
    await expect(new UciEngine(transport).init()).resolves.toMatchObject({ name: "X" });
  });
});

describe("options", () => {
  it("validates, canonicalises the name, sends and fences", async () => {
    const { engine, transport } = scripted();
    await engine.init();
    await engine.setOption("threads", 4);
    await engine.setOption("Clear Hash");
    await engine.setOption("Ponder", false);
    await engine.setOption("SyzygyPath", "/tb");
    expect(transport.sent.slice(2)).toEqual([
      "setoption name Threads value 4",
      "isready",
      "setoption name Clear Hash",
      "isready",
      "setoption name Ponder value false",
      "isready",
      "setoption name SyzygyPath value /tb",
      "isready",
    ]);
  });

  it.each([
    ["Threads", 0, "invalid-option"],
    ["Threads", 1.5, "invalid-option"],
    ["Threads", "4", "invalid-option"],
    ["Hash", 9e12, "invalid-option"],
    ["Ponder", "yes", "invalid-option"],
    ["Clear Hash", 1, "invalid-option"],
    ["SyzygyPath", 3, "invalid-option"],
    ["Nope", 1, "unknown-option"],
  ] as const)("rejects %s = %j with %s", async (name, value, code) => {
    const { engine, transport } = scripted();
    await engine.init();
    await expect(engine.setOption(name, value)).rejects.toMatchObject({ code });
    expect(transport.sent).toEqual(["uci", "isready"]);
  });

  it("validates combo choices", async () => {
    const transport = new ScriptedTransport()
      .on("uci", ["id name X", "option name Style type combo default A var A var B", "uciok"])
      .on("isready", ["readyok"]);
    const engine = new UciEngine(transport);
    await engine.init();
    await engine.setOption("Style", "B");
    await expect(engine.setOption("Style", "C")).rejects.toThrow(/one of A, B/);
  });

  it("refuses options before init", async () => {
    const { engine } = scripted();
    await expect(engine.setOption("Threads", 2)).rejects.toMatchObject({ code: "not-ready" });
  });

  it("sends ucinewgame then fences", async () => {
    const { engine, transport } = scripted();
    await engine.init();
    await engine.newGame();
    expect(transport.sent.slice(2)).toEqual(["ucinewgame", "isready"]);
  });
});

describe("analyse over a scripted Stockfish", () => {
  const goWith = (lines: readonly string[]) => scripted(lines);

  it("sends position, fences, then go; streams typed infos; resolves with lines in multipv order", async () => {
    const { engine, transport } = goWith(STOCKFISH_SEARCH);
    await engine.init();
    const analysis = engine.analyse({ position: START, limits: { depth: 6 }, multiPv: 2 });
    const seen: [number, number][] = [];
    for await (const info of analysis) seen.push([info.depth, info.multipv]);
    expect(seen).toEqual([
      [1, 1],
      [1, 2],
      [2, 1],
      [2, 2],
      [6, 1],
      [6, 2],
    ]);
    const result = await analysis.result;
    expect(result).toMatchObject({ bestMove: "e2e4", ponder: "e7e5", cancelled: false });
    expect(result.lines.map((l) => [l.multipv, l.depth, l.pv[0]])).toEqual([
      [1, 6, "e2e4"],
      [2, 6, "d2d4"],
    ]);
    expect(transport.sent.slice(2)).toEqual([
      "setoption name MultiPV value 2",
      "isready",
      "position fen rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
      "isready",
      "go depth 6",
    ]);
  });

  it("does not resend MultiPV when it is already set", async () => {
    const { engine, transport } = goWith(["bestmove e2e4"]);
    await engine.init();
    await engine.analyse({ position: START, limits: { depth: 1 }, multiPv: 2 }).result;
    await engine.analyse({ position: START, limits: { depth: 1 }, multiPv: 2 }).result;
    expect(transport.sent.filter((l) => l.startsWith("setoption"))).toHaveLength(1);
  });

  it("orders lines by multipv even when the engine prints them out of order", async () => {
    const lines = [
      "info depth 5 multipv 3 score cp 1 pv a2a3",
      "info depth 5 multipv 1 score cp 30 pv e2e4",
      "info depth 5 multipv 2 score cp 20 pv d2d4",
      "bestmove e2e4",
    ];
    const { engine } = goWith(lines);
    await engine.init();
    const result = await engine.analyse({ position: START, limits: { depth: 5 }, multiPv: 3 })
      .result;
    expect(result.lines.map((l) => l.multipv)).toEqual([1, 2, 3]);
  });

  it("prefers an exact line over a later bound at the same multipv, but uses a bound if it is all there is", async () => {
    const { engine } = goWith([
      "info depth 10 multipv 1 score cp 20 pv e2e4",
      LINES.lowerbound,
      "info depth 11 multipv 2 score cp -5 upperbound pv d2d4",
      "bestmove e2e4",
    ]);
    await engine.init();
    const result = await engine.analyse({ position: START, limits: { depth: 11 }, multiPv: 2 })
      .result;
    expect(result.lines[0]?.score).toEqual({ kind: "cp", value: 20 });
    expect(result.lines[1]?.score).toEqual({ kind: "cp", value: -5, bound: "upper" });
  });

  it("a later exact line replaces an earlier bound", async () => {
    const { engine } = goWith([
      "info depth 12 score cp 50 lowerbound pv e2e4",
      "info depth 12 score cp 47 pv e2e4",
      "bestmove e2e4",
    ]);
    await engine.init();
    const result = await engine.analyse({ position: START, limits: { depth: 12 } }).result;
    expect(result.lines).toHaveLength(1);
    expect(result.lines[0]?.score).toEqual({ kind: "cp", value: 47 });
  });

  it("filters progress lines, noise and bestmove-less garbage from the stream", async () => {
    const { engine } = goWith([
      LINES.string,
      LINES.currmove,
      "garbage line",
      "info depth 3 score cp 5 pv e2e4",
      "bestmove e2e4",
    ]);
    await engine.init();
    const infos = [];
    for await (const info of engine.analyse({ position: START, limits: { depth: 3 } })) {
      infos.push(info);
    }
    expect(infos).toHaveLength(1);
  });

  it("reports no move for a position with nothing to play", async () => {
    const { engine } = goWith(["info depth 0 score mate 0", "bestmove (none)"]);
    await engine.init();
    const result = await engine.analyse({ position: START, limits: { depth: 1 } }).result;
    expect(result).toMatchObject({ bestMove: null, ponder: null, lines: [] });
  });

  it("rejects bad arguments before touching the engine", async () => {
    const { engine, transport } = goWith([]);
    await engine.init();
    const sentBefore = transport.sent.length;
    await expect(
      engine.analyse({ position: START, limits: { depth: -1 } }).result,
    ).rejects.toMatchObject({ code: "invalid-argument" });
    await expect(
      engine.analyse({ position: START, limits: { depth: 1 }, multiPv: 1000 }).result,
    ).rejects.toMatchObject({ code: "invalid-argument" });
    await expect(
      engine.analyse({ position: START, limits: { depth: 1 }, multiPv: 1.5 }).result,
    ).rejects.toMatchObject({ code: "invalid-argument" });
    expect(transport.sent.length).toBe(sentBefore);
  });

  it("chess960 needs engine support and switches notation", async () => {
    const bare = new ScriptedTransport().withHandshake();
    const noSupport = new UciEngine(bare);
    await noSupport.init();
    await expect(
      noSupport.analyse({ position: START, limits: { depth: 1 }, chess960: true }).result,
    ).rejects.toMatchObject({ code: "invalid-argument" });

    const { engine, transport } = goWith(["bestmove e2e4"]);
    await engine.init();
    await engine.analyse({ position: START, limits: { depth: 1 }, chess960: true }).result;
    expect(transport.sent).toContain("setoption name UCI_Chess960 value true");
    expect(transport.sent).toContain(
      "position fen rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w HAha - 0 1",
    );
  });

  it("sends searchmoves in the go command", async () => {
    const { engine, transport } = goWith(["bestmove a2a3"]);
    await engine.init();
    const only = legalMoves(START).filter((m) => moveToUci(m) === "a2a3");
    await engine.analyse({ position: START, limits: { movetime: 100 }, searchMoves: only }).result;
    expect(transport.sent.at(-1)).toBe("go searchmoves a2a3 movetime 100");
  });

  it("serialises jobs: the second job starts only after the first bestmove", async () => {
    const transport = new ScriptedTransport()
      .on("uci", STOCKFISH_HANDSHAKE, 1)
      .on("isready", ["readyok"]);
    const engine = new UciEngine(transport);
    await engine.init();
    const first = engine.analyse({ position: START, limits: { depth: 2 } });
    const second = engine.analyse({ position: START, limits: { depth: 3 } });
    await tick();
    expect(transport.sent.filter((l) => l.startsWith("go"))).toEqual(["go depth 2"]);
    transport.emit("bestmove e2e4");
    await first.result;
    await tick();
    expect(transport.sent.filter((l) => l.startsWith("go"))).toEqual(["go depth 2", "go depth 3"]);
    transport.emit("bestmove d2d4");
    expect((await second.result).bestMove).toBe("d2d4");
  });
});

describe("cancellation (scripted)", () => {
  /** Engine that answers `go` with one info, and `stop` with a bestmove. */
  function stoppable() {
    const transport = new ScriptedTransport()
      .on("uci", STOCKFISH_HANDSHAKE, 1)
      .on("isready", ["readyok"])
      .on(/^go /, ["info depth 4 score cp 9 pv e2e4"])
      .on("stop", ["bestmove e2e4"]);
    return { transport, engine: new UciEngine(transport, { stopTimeoutMs: 40 }) };
  }

  it("sends stop exactly once and returns the best-so-far result", async () => {
    const { engine, transport } = stoppable();
    await engine.init();
    const analysis = engine.analyse({ position: START, limits: {} });
    await analysis[Symbol.asyncIterator]().next();
    const [a, b] = await Promise.all([analysis.cancel(), analysis.cancel()]);
    expect(a).toBe(b);
    expect(a).toMatchObject({ cancelled: true, bestMove: "e2e4" });
    expect(a.lines[0]?.depth).toBe(4);
    expect(transport.sent.filter((l) => l === "stop")).toHaveLength(1);
    expect(transport.sent.at(-1)).toBe("stop");
  });

  it("cancelling before the job starts never sends go", async () => {
    const { engine, transport } = stoppable();
    await engine.init();
    const running = engine.analyse({ position: START, limits: {} });
    const queued = engine.analyse({ position: START, limits: { depth: 3 } });
    const cancelledQueued = queued.cancel();
    await running[Symbol.asyncIterator]().next();
    await running.cancel();
    expect(await cancelledQueued).toMatchObject({ cancelled: true, bestMove: null, lines: [] });
    expect(transport.sent.filter((l) => l.startsWith("go"))).toHaveLength(1);
  });

  it("does not leak a stale bestmove into the next job", async () => {
    // The engine answers stop late: its bestmove for job 1 arrives just before readyok of job 2.
    const transport = new ScriptedTransport()
      .on("uci", STOCKFISH_HANDSHAKE, 1)
      .on("isready", ["readyok"]);
    const engine = new UciEngine(transport, { stopTimeoutMs: 20 });
    await engine.init();
    const first = engine.analyse({ position: START, limits: {} });
    await tick();
    const cancel = first.cancel();
    await expect(cancel).rejects.toMatchObject({ code: "timeout" });
    // Engine finally wakes up: stale bestmove, which must not end the next search.
    const second = engine.analyse({ position: START, limits: { depth: 7 } });
    transport.emit("bestmove a2a3");
    await tick();
    transport.emit("info depth 7 score cp 11 pv e2e4", "bestmove e2e4");
    const result = await second.result;
    expect(result.bestMove).toBe("e2e4");
    expect(result.lines[0]?.depth).toBe(7);
  });

  it("aborting via signal behaves like cancel, and a pre-aborted signal never starts", async () => {
    const { engine, transport } = stoppable();
    await engine.init();
    const controller = newAbortController();
    const analysis = engine.analyse({ position: START, limits: {}, signal: controller.signal });
    await analysis[Symbol.asyncIterator]().next();
    controller.abort();
    expect(await analysis.result).toMatchObject({ cancelled: true, bestMove: "e2e4" });

    const pre = newAbortController();
    pre.abort();
    const before = transport.sent.length;
    const result = await engine.analyse({ position: START, limits: {}, signal: pre.signal }).result;
    expect(result.cancelled).toBe(true);
    expect(transport.sent.length).toBe(before);
  });

  it("stop() cancels the running and the queued searches", async () => {
    const { engine } = stoppable();
    await engine.init();
    const a = engine.analyse({ position: START, limits: {} });
    const b = engine.analyse({ position: START, limits: {} });
    await a[Symbol.asyncIterator]().next();
    await engine.stop();
    expect((await a.result).cancelled).toBe(true);
    expect((await b.result).cancelled).toBe(true);
    await engine.stop(); // idle: no-op
  });

  it("times out when the engine ignores stop, and the engine stays usable", async () => {
    const transport = new ScriptedTransport()
      .on("uci", STOCKFISH_HANDSHAKE, 1)
      .on("isready", ["readyok"]);
    const engine = new UciEngine(transport, { stopTimeoutMs: 15 });
    await engine.init();
    const hung = engine.analyse({ position: START, limits: {} });
    await tick();
    await expect(hung.cancel()).rejects.toMatchObject({ code: "timeout" });
    await expect(hung.result).rejects.toBeInstanceOf(EngineError);
    await expect(engine.stop()).resolves.toBeUndefined();
  });

  it("quit stops a running search first, sends quit and closes the transport", async () => {
    const { engine, transport } = stoppable();
    await engine.init();
    const analysis = engine.analyse({ position: START, limits: {} });
    await analysis[Symbol.asyncIterator]().next();
    await engine.quit();
    expect((await analysis.result).cancelled).toBe(true);
    expect(transport.sent.slice(-2)).toEqual(["stop", "quit"]);
    expect(transport.closed).toBe(true);
    await expect(engine.newGame()).rejects.toMatchObject({ code: "closed" });
  });
});

describe("failures and backpressure", () => {
  it("a crash mid-search fails the result and the stream with closed", async () => {
    const { engine, transport } = scripted(["info depth 2 score cp 1 pv e2e4"]);
    await engine.init();
    const analysis = engine.analyse({ position: START, limits: {} });
    const iterator = analysis[Symbol.asyncIterator]();
    await iterator.next();
    const pending = iterator.next();
    transport.crash(new Error("worker terminated"));
    await expect(pending).rejects.toMatchObject({ code: "closed" });
    await expect(analysis.result).rejects.toMatchObject({ code: "closed" });
    await expect(iterator.next()).rejects.toMatchObject({ code: "closed" });
  });

  it("jobs queued behind a crash fail instead of hanging", async () => {
    const { engine, transport } = scripted();
    await engine.init();
    transport.crash();
    await expect(
      engine.analyse({ position: START, limits: { depth: 1 } }).result,
    ).rejects.toMatchObject({ code: "closed" });
  });

  it("drops the oldest unread infos beyond the buffer, never the result", async () => {
    const total = MAX_BUFFERED_INFOS + 40;
    const lines = Array.from(
      { length: total },
      (_, i) => `info depth ${i + 1} score cp ${i} pv e2e4`,
    );
    const { engine } = scripted([...lines, "bestmove e2e4"]);
    await engine.init();
    const analysis = engine.analyse({ position: START, limits: { depth: total } });
    const result = await analysis.result;
    expect(result.lines[0]?.depth).toBe(total);
    const seen: number[] = [];
    for await (const info of analysis) seen.push(info.depth);
    expect(seen).toHaveLength(MAX_BUFFERED_INFOS);
    expect(seen[0]).toBe(total - MAX_BUFFERED_INFOS + 1);
    expect(seen.at(-1)).toBe(total);
  });

  it("leaving a for-await early does not cancel the search", async () => {
    const engine = new FakeEngine({ stepDelayMs: 1 });
    await engine.init();
    const analysis = engine.analyse({ position: START, limits: { depth: 5 } });
    for await (const _info of analysis) break;
    expect((await analysis.result).cancelled).toBe(false);
  });

  it("ignores a bestmove that arrives while nothing is searching", async () => {
    const { engine, transport } = scripted(["bestmove e2e4"]);
    await engine.init();
    transport.emit("bestmove a2a3", "info depth 3 score cp 1 pv a2a3");
    const result = await engine.analyse({ position: START, limits: { depth: 1 } }).result;
    expect(result.bestMove).toBe("e2e4");
    expect(result.lines).toEqual([]);
  });
});

describe("FakeEngine", () => {
  it("steps deterministically in manual mode", async () => {
    const engine = new FakeEngine({ mode: "manual" });
    await engine.init();
    const analysis = engine.analyse({ position: START, limits: { depth: 2 }, multiPv: 2 });
    const fake = engine.transport;
    while (!fake.searching) await tick();
    fake.step();
    fake.step();
    fake.step(); // reaches the target: bestmove
    const result = await analysis.result;
    expect(result.lines.map((l) => [l.multipv, l.depth])).toEqual([
      [1, 2],
      [2, 2],
    ]);
    expect(fake.received).toContain("go depth 2");
    fake.step(); // idle: no-op
  });

  it("answers an unparseable position and a position with a bad FEN with no move", async () => {
    const engine = new FakeEngine();
    await engine.init();
    engine.transport.send("position fen nonsense");
    engine.transport.send("go depth 1");
    engine.transport.send("frobnicate");
    engine.transport.send("stop");
    const checkmate = parseFen("7k/8/8/8/8/8/5q2/6qK w - - 0 1");
    if (!checkmate.ok) throw new Error("fixture");
    const result = await engine.analyse({ position: checkmate.value, limits: { depth: 2 } }).result;
    expect(result.bestMove).toBeNull();
    await engine.quit();
    expect(engine.transport.closed).toBe(true);
  });
});
