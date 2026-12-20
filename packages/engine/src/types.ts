import type { Move, Position } from "@kingside/chess-core";

/**
 * The slice of `AbortSignal` this package needs. The library tsconfig has no DOM types, but a
 * real `AbortSignal` (browser, Node, Tauri WebView) satisfies it structurally.
 */
export interface AbortSignalLike {
  readonly aborted: boolean;
  addEventListener(type: "abort", listener: () => void, options?: { once?: boolean }): void;
  removeEventListener(type: "abort", listener: () => void): void;
}

/**
 * An engine score, from the point of view of the side to move (the UCI convention). The transport
 * keeps it that way; `normaliseScore` in `./eval` converts it to White's point of view.
 *
 * - `cp`: centipawns, 100 = one pawn.
 * - `mate`: moves until mate. Positive means the side to move delivers mate, negative means it
 *   gets mated. `mate: 0` is "already checkmated".
 *
 * `bound` is set when the search failed high or low of its aspiration window: the real score is
 * at least (`lower`) or at most (`upper`) this value. Final results never use bounded lines when
 * an exact one exists for the same depth.
 */
export type Score =
  | { readonly kind: "cp"; readonly value: number; readonly bound?: ScoreBound }
  | { readonly kind: "mate"; readonly value: number; readonly bound?: ScoreBound };

export type ScoreBound = "lower" | "upper";

/** Win/draw/loss expectation in per-mille (sums to 1000), from `UCI_ShowWDL`. */
export interface Wdl {
  readonly win: number;
  readonly draw: number;
  readonly loss: number;
}

/**
 * One finished iteration of one line, as delivered while a search runs. The numeric optional
 * fields are present when the engine reported them.
 */
export interface AnalysisInfo {
  readonly depth: number;
  readonly seldepth?: number;
  /** 1-based line index. Always 1 unless MultiPV is above 1. */
  readonly multipv: number;
  readonly score: Score;
  readonly wdl?: Wdl;
  /** Principal variation in UCI notation. See {@link pvToMoves} to validate against a position. */
  readonly pv: readonly string[];
  readonly nodes?: number;
  readonly nps?: number;
  /** Milliseconds since the search started. */
  readonly time?: number;
  /** Transposition-table fill in per-mille. */
  readonly hashfull?: number;
  readonly tbhits?: number;
}

/** When to stop. The first limit reached wins; no limit at all means "until cancelled". */
export interface AnalysisLimits {
  readonly depth?: number;
  /** Milliseconds. */
  readonly movetime?: number;
  readonly nodes?: number;
  /** Stop once a mate in this many moves is found. */
  readonly mate?: number;
}

export interface AnalysisRequest {
  readonly position: Position;
  readonly limits: AnalysisLimits;
  /** Number of lines to report (UCI `MultiPV`). Default 1. */
  readonly multiPv?: number;
  /** Restrict the root to these moves (UCI `searchmoves`), e.g. to score the move that was played. */
  readonly searchMoves?: readonly Move[];
  /** Write castling as king-takes-rook and enable `UCI_Chess960`. Default false. */
  readonly chess960?: boolean;
  /** Aborting acts like {@link Analysis.cancel}: the search stops and `result` resolves. */
  readonly signal?: AbortSignalLike;
}

/** The final answer of one search. */
export interface AnalysisResult {
  /** Best move in UCI notation, or `null` when there is none (checkmate or stalemate). */
  readonly bestMove: string | null;
  readonly ponder: string | null;
  /**
   * The last exact info for each line, ordered by `multipv` (1, 2, ...). When the search was
   * cancelled these are the best-so-far lines.
   */
  readonly lines: readonly AnalysisInfo[];
  /** True when `cancel()`, `stop()` or the request's signal ended the search early. */
  readonly cancelled: boolean;
}

/**
 * A running search. Iterate it to stream {@link AnalysisInfo}; await `result` for the final
 * answer. Iteration ends when the engine sends `bestmove`. You may ignore the stream entirely.
 *
 * Backpressure: the engine never waits for the consumer. Each analysis buffers at most
 * {@link MAX_BUFFERED_INFOS} unread infos and drops the oldest first, because an older line is
 * superseded by a newer one at a greater depth. `result` is never affected by dropping.
 */
export interface Analysis extends AsyncIterable<AnalysisInfo> {
  readonly result: Promise<AnalysisResult>;
  /** Asks the engine to stop and resolves with the best-so-far result. Idempotent. */
  cancel(): Promise<AnalysisResult>;
}

export const MAX_BUFFERED_INFOS = 256;

/** One option the engine advertised in reply to `uci`. */
export type EngineOptionSpec =
  | {
      readonly type: "spin";
      readonly name: string;
      readonly default: number;
      readonly min: number;
      readonly max: number;
    }
  | { readonly type: "check"; readonly name: string; readonly default: boolean }
  | {
      readonly type: "combo";
      readonly name: string;
      readonly default: string;
      readonly choices: readonly string[];
    }
  | { readonly type: "string"; readonly name: string; readonly default: string }
  | { readonly type: "button"; readonly name: string };

/** What the UI may offer, discovered from the `uci` handshake. */
export interface EngineCapabilities {
  readonly name: string;
  readonly author: string;
  readonly options: readonly EngineOptionSpec[];
  /** Maximum `Threads`, or 1 when the engine has no such option. */
  readonly maxThreads: number;
  /** Maximum `Hash` in MB, or 0 when the engine has no such option. */
  readonly maxHashMb: number;
  /** Maximum `MultiPV`, or 1. */
  readonly maxMultiPv: number;
  readonly nnue: boolean;
  readonly chess960: boolean;
  readonly showWdl: boolean;
}

export type OptionValue = string | number | boolean;

export interface InitOptions {
  /** Time allowed for the whole `uci` + `isready` handshake. Default 10 000 ms. */
  readonly timeoutMs?: number;
  readonly signal?: AbortSignalLike;
}

/**
 * The platform-agnostic engine. Web Worker, Tauri sidecar and Capacitor plugin adapters all
 * produce one by giving a {@link Transport} to `UciEngine`; consumers only see this interface.
 *
 * One search runs at a time. Calling `analyse` while another search is running queues the new
 * one behind it, so a `stop` can never be confused with a later job's output.
 */
export interface Engine {
  /** Null until `init()` has resolved. */
  readonly capabilities: EngineCapabilities | null;
  /** The `uci`/`uciok` + `isready`/`readyok` handshake. Must resolve before anything else. */
  init(options?: InitOptions): Promise<EngineCapabilities>;
  /** `setoption`, validated against the advertised spec, then fenced with `isready`. */
  setOption(name: string, value?: OptionValue): Promise<void>;
  /** `ucinewgame`: forget the previous game's hash and history. */
  newGame(): Promise<void>;
  analyse(request: AnalysisRequest): Analysis;
  /** Cancels the running search (if any) and resolves once the engine is idle again. */
  stop(): Promise<void>;
  /** Sends `quit` and closes the transport. Safe to call twice. */
  quit(): Promise<void>;
}
