import { legalMoves, type Move, makeMove, moveToUci, parseFen } from "@kingside/chess-core";
import { startTimer } from "../timers.ts";
import type { Transport, Unsubscribe } from "../transport.ts";
import { UciEngine, type UciEngineOptions } from "../uci-engine.ts";

declare function queueMicrotask(callback: () => void): void;

export interface FakeEngineOptions {
  /** `uci` is never answered, to exercise the handshake timeout. */
  readonly silent?: boolean;
  /** Deepest iteration of an unbounded search (`go infinite`). Default 20. */
  readonly maxDepth?: number;
  /**
   * `auto` (default) emits one depth per `stepDelayMs`. `manual` emits only when the test calls
   * `step()`, for fully deterministic interleavings.
   */
  readonly mode?: "auto" | "manual";
  readonly stepDelayMs?: number;
  /** Replaces the default Stockfish-like option list printed in reply to `uci`. */
  readonly optionLines?: readonly string[];
}

export const STOCKFISH_LIKE_OPTIONS: readonly string[] = [
  "option name Threads type spin default 1 min 1 max 1024",
  "option name Hash type spin default 16 min 1 max 33554432",
  "option name Clear Hash type button",
  "option name MultiPV type spin default 1 min 1 max 256",
  "option name Skill Level type spin default 20 min 0 max 20",
  "option name UCI_Chess960 type check default false",
  "option name UCI_ShowWDL type check default false",
  "option name Use NNUE type check default true",
  "option name EvalFile type string default nn-1c0000000000.nnue",
  "option name Syzygy50MoveRule type check default true",
  "option name Style type combo default Normal var Normal var Aggressive",
];

interface Search {
  readonly moves: Move[];
  readonly targetDepth: number;
  readonly infinite: boolean;
  depth: number;
  cancelTimer: () => void;
}

/**
 * A deterministic stand-in for Stockfish speaking real UCI over a {@link Transport}. It searches
 * nothing: for the position it receives it lists the legal moves and "finds" move `i` as line `i`
 * with a score that improves with depth, so tests can assert exact output. It behaves like the
 * real engine where the protocol matters: replies arrive asynchronously, `isready` is answered in
 * order, `stop` while idle is ignored, and `bestmove` always ends a `go`.
 */
export class FakeUciTransport implements Transport {
  /** Every line the client sent. */
  readonly received: string[] = [];
  closed = false;
  private readonly lineHandlers = new Set<(line: string) => void>();
  private readonly closeHandlers = new Set<(error?: Error) => void>();
  private readonly settings = new Map<string, string>([["MultiPV", "1"]]);
  private fen = "";
  private search: Search | null = null;
  private readonly options: Required<Omit<FakeEngineOptions, "silent">> & { silent: boolean };

  constructor(options: FakeEngineOptions = {}) {
    this.options = {
      silent: options.silent ?? false,
      maxDepth: options.maxDepth ?? 20,
      mode: options.mode ?? "auto",
      stepDelayMs: options.stepDelayMs ?? 0,
      optionLines: options.optionLines ?? STOCKFISH_LIKE_OPTIONS,
    };
  }

  get searching(): boolean {
    return this.search !== null;
  }

  send(line: string): void {
    this.received.push(line);
    const [command = "", ...rest] = line.trim().split(/\s+/);
    switch (command) {
      case "uci":
        if (this.options.silent) return;
        this.reply(
          "id name FakeFish 1",
          "id author Kingside",
          ...this.options.optionLines,
          "uciok",
        );
        return;
      case "isready":
        this.reply("readyok");
        return;
      case "setoption": {
        const valueAt = rest.indexOf("value");
        const name = rest.slice(1, valueAt === -1 ? undefined : valueAt).join(" ");
        if (valueAt !== -1) this.settings.set(name, rest.slice(valueAt + 1).join(" "));
        return;
      }
      case "position":
        this.fen = rest
          .slice(1, rest.indexOf("moves") === -1 ? undefined : rest.indexOf("moves"))
          .join(" ");
        return;
      case "go":
        this.go(rest);
        return;
      case "stop":
        if (this.search !== null) this.finish();
        return;
      case "quit":
        this.close();
        return;
      default:
        return; // ucinewgame and anything unknown: a real engine ignores it
    }
  }

  /** Manual mode: emit the next iteration (all lines), or end the search if that was the last. */
  step(): void {
    const search = this.search;
    if (search === null) return;
    if (search.depth >= search.targetDepth) {
      if (!search.infinite) this.finish();
      return;
    }
    search.depth += 1;
    const lines = Math.min(Number(this.settings.get("MultiPV")), search.moves.length);
    const base = parseFen(this.fen);
    for (let i = 0; i < lines; i += 1) {
      const move = search.moves[i] as Move;
      const pv = [moveToUci(move)];
      if (base.ok) {
        const reply = legalMoves(makeMove(base.value, move))[0];
        if (reply !== undefined) pv.push(moveToUci(reply));
      }
      const cp = search.depth * 4 - i * 25;
      const nodes = search.depth * 1000 * (i + 1);
      this.reply(
        `info depth ${search.depth} seldepth ${search.depth + 2} multipv ${i + 1} score cp ${cp} ` +
          `nodes ${nodes} nps 1000000 hashfull ${search.depth} tbhits 0 time ${search.depth * 3} pv ${pv.join(" ")}`,
      );
    }
    if (this.options.mode === "auto") this.schedule();
  }

  onLine(handler: (line: string) => void): Unsubscribe {
    this.lineHandlers.add(handler);
    return () => this.lineHandlers.delete(handler);
  }

  onClose(handler: (error?: Error) => void): Unsubscribe {
    this.closeHandlers.add(handler);
    return () => this.closeHandlers.delete(handler);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.search?.cancelTimer();
    this.search = null;
  }

  private go(args: readonly string[]): void {
    if (this.search !== null) return;
    const parsed = parseFen(this.fen);
    if (!parsed.ok) {
      this.reply("bestmove (none)");
      return;
    }
    let moves = legalMoves(parsed.value);
    const restrictAt = args.indexOf("searchmoves");
    if (restrictAt !== -1) {
      const allowed = new Set<string>();
      for (const token of args.slice(restrictAt + 1)) {
        if (!/^[a-h][1-8][a-h][1-8][nbrq]?$/.test(token)) break;
        allowed.add(token);
      }
      moves = moves.filter((m) => allowed.has(moveToUci(m)));
    }
    if (moves.length === 0) {
      this.reply("info depth 0 score mate 0", "bestmove (none)");
      return;
    }
    const depthAt = args.indexOf("depth");
    const depth = depthAt === -1 ? null : Number(args[depthAt + 1]);
    this.search = {
      moves,
      targetDepth: depth ?? this.options.maxDepth,
      infinite: depth === null,
      depth: 0,
      cancelTimer: () => {},
    };
    if (this.options.mode === "auto") this.schedule();
  }

  private schedule(): void {
    const search = this.search;
    if (search === null) return;
    search.cancelTimer = startTimer(this.options.stepDelayMs, () => this.step());
  }

  private finish(): void {
    const search = this.search;
    if (search === null) return;
    search.cancelTimer();
    this.search = null;
    const best = search.moves[0] as Move;
    const base = parseFen(this.fen);
    let ponder = "";
    if (base.ok) {
      const reply = legalMoves(makeMove(base.value, best))[0];
      if (reply !== undefined) ponder = ` ponder ${moveToUci(reply)}`;
    }
    this.reply(`bestmove ${moveToUci(best)}${ponder}`);
  }

  /** Engine output reaches the client asynchronously, like a worker message or a stdout read. */
  private reply(...lines: string[]): void {
    queueMicrotask(() => {
      if (this.closed) return;
      for (const line of lines) for (const handler of [...this.lineHandlers]) handler(line);
    });
  }
}

/** A {@link UciEngine} wired to a {@link FakeUciTransport}; the transport stays reachable. */
export class FakeEngine extends UciEngine {
  readonly transport: FakeUciTransport;

  constructor(options: FakeEngineOptions & UciEngineOptions = {}) {
    const transport = new FakeUciTransport(options);
    super(transport, options);
    this.transport = transport;
  }
}
