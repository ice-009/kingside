import { toFen } from "@kingside/chess-core";
import { EngineError } from "./errors.ts";
import { startTimer } from "./timers.ts";
import type { Transport } from "./transport.ts";
import {
  type AbortSignalLike,
  type Analysis,
  type AnalysisInfo,
  type AnalysisRequest,
  type AnalysisResult,
  type Engine,
  type EngineCapabilities,
  type EngineOptionSpec,
  type InitOptions,
  MAX_BUFFERED_INFOS,
  type OptionValue,
} from "./types.ts";
import {
  goCommand,
  IS_READY,
  NEW_GAME,
  parseLine,
  positionCommand,
  QUIT,
  STOP,
  setOptionCommand,
  toAnalysisInfo,
  UCI,
  type UciMessage,
} from "./uci.ts";

export interface UciEngineOptions {
  /** Default time for the `uci` handshake. */
  readonly handshakeTimeoutMs?: number;
  /** Time for each `isready` fence. */
  readonly fenceTimeoutMs?: number;
  /** Time the engine gets to answer `stop` with `bestmove`. */
  readonly stopTimeoutMs?: number;
}

interface Waiter {
  /** Sees every message while registered; returns true when the wait is satisfied. */
  readonly match: (message: UciMessage) => boolean;
  readonly resolve: () => void;
  readonly reject: (error: EngineError) => void;
}

const EMPTY_RESULT: AnalysisResult = { bestMove: null, ponder: null, lines: [], cancelled: true };

/** One `analyse()` call: its buffered stream, its result promise and its cancellation state. */
class Job {
  readonly request: AnalysisRequest;
  readonly analysis: Analysis;
  cancelRequested = false;
  /** Set once `go` has been sent: only then does `stop` mean anything to the engine. */
  searching = false;
  stopSent = false;
  settled = false;
  /** Resolves when the job has fully finished (success or failure), never rejects. */
  readonly finished: Promise<void>;

  private readonly exact = new Map<number, AnalysisInfo>();
  private readonly bounded = new Map<number, AnalysisInfo>();
  private readonly queue: AnalysisInfo[] = [];
  private waiting: ((r: IteratorResult<AnalysisInfo>) => void) | null = null;
  private waitingFail: ((e: unknown) => void) | null = null;
  private ended = false;
  private failure: unknown = null;
  private resolveResult!: (r: AnalysisResult) => void;
  private rejectResult!: (e: unknown) => void;
  private resolveFinished!: () => void;
  private detachSignal: () => void = () => {};

  constructor(request: AnalysisRequest, onCancel: (job: Job) => Promise<AnalysisResult>) {
    this.request = request;
    const result = new Promise<AnalysisResult>((resolve, reject) => {
      this.resolveResult = resolve;
      this.rejectResult = reject;
    });
    result.catch(() => {}); // callers who only iterate must not trigger unhandledrejection
    this.finished = new Promise<void>((resolve) => {
      this.resolveFinished = resolve;
    });
    this.analysis = {
      result,
      cancel: () => onCancel(this),
      [Symbol.asyncIterator]: () => this.iterator(),
    };
    const signal: AbortSignalLike | undefined = request.signal;
    if (signal !== undefined) {
      const onAbort = () => void onCancel(this);
      if (signal.aborted) this.cancelRequested = true;
      else signal.addEventListener("abort", onAbort, { once: true });
      this.detachSignal = () => signal.removeEventListener("abort", onAbort);
    }
  }

  /** Records an info from the engine and hands it to the stream. */
  pushInfo(info: AnalysisInfo): void {
    if (info.score.bound === undefined) {
      this.exact.set(info.multipv, info);
      this.bounded.delete(info.multipv);
    } else if (!this.exact.has(info.multipv)) {
      this.bounded.set(info.multipv, info);
    }
    if (this.waiting !== null) {
      const resolve = this.waiting;
      this.waiting = null;
      this.waitingFail = null;
      resolve({ value: info, done: false });
      return;
    }
    this.queue.push(info);
    if (this.queue.length > MAX_BUFFERED_INFOS) this.queue.shift();
  }

  lines(): AnalysisInfo[] {
    const merged = new Map([...this.bounded, ...this.exact]);
    return [...merged.values()].sort((a, b) => a.multipv - b.multipv);
  }

  succeed(result: AnalysisResult): void {
    this.settle(() => this.resolveResult(result));
  }

  fail(error: unknown): void {
    this.failure = error;
    this.settle(() => this.rejectResult(error));
  }

  private settle(report: () => void): void {
    if (this.settled) return;
    this.settled = true;
    this.detachSignal();
    report();
    this.ended = true;
    if (this.waiting !== null) {
      const resolve = this.waiting;
      const reject = this.waitingFail;
      this.waiting = null;
      this.waitingFail = null;
      if (this.failure !== null && reject !== null) reject(this.failure);
      else resolve({ value: undefined, done: true });
    }
    this.resolveFinished();
  }

  private iterator(): AsyncIterator<AnalysisInfo> {
    return {
      next: () => {
        const buffered = this.queue.shift();
        if (buffered !== undefined) return Promise.resolve({ value: buffered, done: false });
        if (this.ended) {
          return this.failure !== null
            ? Promise.reject(this.failure)
            : Promise.resolve({ value: undefined, done: true });
        }
        return new Promise((resolve, reject) => {
          this.waiting = resolve;
          this.waitingFail = reject;
        });
      },
      // Leaving a `for await` early does not stop the engine: call `cancel()` for that.
      return: () => Promise.resolve({ value: undefined, done: true }),
    };
  }
}

/**
 * A UCI engine behind any {@link Transport}. This class is the state machine; the transport is
 * only a pipe.
 *
 * ```text
 * new --init--> ready --analyse--> searching --bestmove--> ready
 *                                      | stop (cancel/abort)
 *                                      v
 *                                  stopping --bestmove--> ready        any --close--> closed
 * ```
 */
export class UciEngine implements Engine {
  #capabilities: EngineCapabilities | null = null;
  #state: "new" | "ready" | "closed" = "new";
  #closeError: Error | undefined;
  readonly #transport: Transport;
  readonly #handshakeTimeoutMs: number;
  readonly #fenceTimeoutMs: number;
  readonly #stopTimeoutMs: number;
  readonly #waiters = new Set<Waiter>();
  readonly #values = new Map<string, OptionValue>();
  readonly #jobs = new Set<Job>();
  #active: Job | null = null;
  #onBestMove: ((message: UciMessage & { type: "bestmove" }) => void) | null = null;
  #tail: Promise<unknown> = Promise.resolve();

  constructor(transport: Transport, options: UciEngineOptions = {}) {
    this.#transport = transport;
    this.#handshakeTimeoutMs = options.handshakeTimeoutMs ?? 10_000;
    this.#fenceTimeoutMs = options.fenceTimeoutMs ?? 10_000;
    this.#stopTimeoutMs = options.stopTimeoutMs ?? 5_000;
    transport.onLine((line) => this.#dispatch(parseLine(line)));
    transport.onClose((error) => this.#handleClose(error));
  }

  get capabilities(): EngineCapabilities | null {
    return this.#capabilities;
  }

  // -- handshake ----------------------------------------------------------------------------

  async init(options: InitOptions = {}): Promise<EngineCapabilities> {
    if (this.#capabilities !== null) return this.#capabilities;
    this.#assertOpen();
    const timeoutMs = options.timeoutMs ?? this.#handshakeTimeoutMs;
    const deadline = Date.now() + timeoutMs;
    let name = "";
    let author = "";
    const specs: EngineOptionSpec[] = [];
    await this.#exchange(
      UCI,
      (message) => {
        if (message.type === "id") {
          if (message.field === "name") name = message.value;
          else author = message.value;
        } else if (message.type === "option") {
          specs.push(message.spec);
        }
        return message.type === "uciok";
      },
      timeoutMs,
      "uciok",
      options.signal,
    );
    await this.#fence(Math.max(0, deadline - Date.now()), options.signal);
    for (const spec of specs) {
      if (spec.type === "spin") this.#values.set(spec.name, spec.default);
      else if (spec.type === "check") this.#values.set(spec.name, spec.default);
      else if (spec.type === "combo" || spec.type === "string") {
        this.#values.set(spec.name, spec.default);
      }
    }
    this.#capabilities = deriveCapabilities(name, author, specs);
    this.#state = "ready";
    return this.#capabilities;
  }

  // -- configuration ------------------------------------------------------------------------

  setOption(name: string, value?: OptionValue): Promise<void> {
    return this.#enqueue(() => this.#setOptionNow(name, value));
  }

  newGame(): Promise<void> {
    return this.#enqueue(async () => {
      this.#assertReady();
      this.#transport.send(NEW_GAME);
      await this.#fence();
    });
  }

  // -- searching ----------------------------------------------------------------------------

  analyse(request: AnalysisRequest): Analysis {
    const job = new Job(request, (target) => this.#cancel(target));
    this.#jobs.add(job);
    const run = this.#enqueue(() => this.#run(job));
    run.catch((error: unknown) => job.fail(error));
    void job.finished.then(() => this.#jobs.delete(job));
    return job.analysis;
  }

  async stop(): Promise<void> {
    const jobs = [...this.#jobs];
    await Promise.all(jobs.map((job) => this.#cancel(job).catch(() => EMPTY_RESULT)));
  }

  async quit(): Promise<void> {
    if (this.#state === "closed") return;
    await this.stop();
    if (this.#isClosed()) return;
    this.#state = "closed";
    this.#failWaiters(new EngineError("closed", "engine was quit"));
    this.#transport.send(QUIT);
    await this.#transport.close();
  }

  // -- internals ----------------------------------------------------------------------------

  /** Runs `task` after everything queued before it; one failure does not poison the queue. */
  #enqueue<T>(task: () => Promise<T>): Promise<T> {
    const next = this.#tail.then(task);
    this.#tail = next.catch(() => {});
    return next;
  }

  #isClosed(): boolean {
    return this.#state === "closed";
  }

  #assertOpen(): void {
    if (this.#state === "closed") {
      throw new EngineError("closed", "engine is closed", { cause: this.#closeError });
    }
  }

  #assertReady(): void {
    this.#assertOpen();
    if (this.#state !== "ready") {
      throw new EngineError("not-ready", "call init() and wait for it before using the engine");
    }
  }

  #dispatch(message: UciMessage): void {
    for (const waiter of [...this.#waiters]) {
      if (waiter.match(message)) {
        this.#waiters.delete(waiter);
        waiter.resolve();
      }
    }
    const job = this.#active;
    if (job === null || !job.searching) return; // a bestmove with no search is stale: drop it
    if (message.type === "info") {
      const info = toAnalysisInfo(message.info);
      if (info !== null) job.pushInfo(info);
    } else if (message.type === "bestmove") {
      this.#onBestMove?.(message);
    }
  }

  #handleClose(error: Error | undefined): void {
    if (this.#state === "closed") return;
    this.#state = "closed";
    this.#closeError = error;
    const failure = new EngineError("closed", "engine transport closed", { cause: error });
    this.#failWaiters(failure);
    this.#active?.fail(failure);
  }

  #failWaiters(error: EngineError): void {
    for (const waiter of [...this.#waiters]) waiter.reject(error);
    this.#waiters.clear();
  }

  /**
   * Registers the waiter before sending, so a transport that answers synchronously cannot beat
   * the listener, then sends `command` and waits for `match`.
   */
  #exchange(
    command: string | null,
    match: (message: UciMessage) => boolean,
    timeoutMs: number,
    what: string,
    signal?: AbortSignalLike,
  ): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      if (signal?.aborted) {
        reject(new EngineError("aborted", `aborted while waiting for ${what}`));
        return;
      }
      let cancelTimer = () => {};
      const detach = () => {
        cancelTimer();
        signal?.removeEventListener("abort", onAbort);
        this.#waiters.delete(waiter);
      };
      const waiter: Waiter = {
        match,
        resolve: () => {
          detach();
          resolve();
        },
        reject: (error) => {
          detach();
          reject(error);
        },
      };
      const onAbort = () =>
        waiter.reject(new EngineError("aborted", `aborted waiting for ${what}`));
      signal?.addEventListener("abort", onAbort, { once: true });
      cancelTimer = startTimer(timeoutMs, () =>
        waiter.reject(new EngineError("timeout", `engine did not send ${what} in ${timeoutMs} ms`)),
      );
      this.#waiters.add(waiter);
      if (command !== null) this.#transport.send(command);
    });
  }

  /** `isready` / `readyok`: everything the engine was told before is now processed. */
  #fence(timeoutMs = this.#fenceTimeoutMs, signal?: AbortSignalLike): Promise<void> {
    return this.#exchange(IS_READY, (m) => m.type === "readyok", timeoutMs, "readyok", signal);
  }

  async #setOptionNow(name: string, value?: OptionValue): Promise<void> {
    this.#assertReady();
    const spec = this.#capabilities?.options.find(
      (o) => o.name.toLowerCase() === name.toLowerCase(),
    );
    if (spec === undefined) {
      throw new EngineError("unknown-option", `engine has no option "${name}"`);
    }
    checkValue(spec, value);
    this.#transport.send(setOptionCommand(spec.name, value));
    if (value !== undefined) this.#values.set(spec.name, value);
    await this.#fence();
  }

  /** Sets an option only when it differs from what the engine currently has. */
  async #ensureOption(name: string, value: OptionValue): Promise<void> {
    if (this.#values.get(name) === value) return;
    await this.#setOptionNow(name, value);
  }

  #cancel(job: Job): Promise<AnalysisResult> {
    job.cancelRequested = true;
    if (job.searching && !job.stopSent && !job.settled) {
      job.stopSent = true; // `stop` once; the job stays active until the engine's bestmove
      this.#transport.send(STOP);
      this.#armStopTimer(job);
    }
    return job.finished.then(() => job.analysis.result);
  }

  readonly #stopTimers = new Map<Job, () => void>();

  #armStopTimer(job: Job): void {
    if (this.#stopTimers.has(job)) return;
    const cancel = startTimer(this.#stopTimeoutMs, () => {
      job.fail(
        new EngineError("timeout", `engine did not answer stop in ${this.#stopTimeoutMs} ms`),
      );
    });
    this.#stopTimers.set(job, cancel);
  }

  async #run(job: Job): Promise<void> {
    if (job.settled) return;
    const { request } = job;
    if (job.cancelRequested) {
      job.succeed(EMPTY_RESULT);
      return;
    }
    this.#assertReady();
    const caps = this.#capabilities as EngineCapabilities;
    const multiPv = request.multiPv ?? 1;
    if (!Number.isInteger(multiPv) || multiPv < 1 || multiPv > caps.maxMultiPv) {
      throw new EngineError(
        "invalid-argument",
        `multiPv must be an integer from 1 to ${caps.maxMultiPv}, got ${multiPv}`,
      );
    }
    const chess960 = request.chess960 === true;
    if (chess960 && !caps.chess960) {
      throw new EngineError("invalid-argument", "engine does not support UCI_Chess960");
    }
    // Build every command first: bad limits fail before anything is sent to the engine.
    const go = goCommand(request.limits, request.searchMoves, chess960);
    const position = positionCommand(toFen(request.position, chess960 ? "shredder" : "xfen"));

    if (caps.maxMultiPv > 1) await this.#ensureOption("MultiPV", multiPv);
    if (caps.chess960) await this.#ensureOption("UCI_Chess960", chess960);
    this.#transport.send(position);
    // The fence: once readyok returns, any stale `bestmove` from earlier work has been consumed.
    await this.#fence();
    if (job.cancelRequested) {
      job.succeed(EMPTY_RESULT);
      return;
    }

    this.#active = job;
    const done = new Promise<{ bestMove: string | null; ponder: string | null }>((resolve) => {
      this.#onBestMove = (m) => resolve({ bestMove: m.move, ponder: m.ponder });
    });
    job.searching = true;
    this.#transport.send(go);
    try {
      const closed = job.finished.then(() => null);
      const outcome = await Promise.race([done, closed]);
      if (outcome === null) return; // failed (closed transport or stop timeout), already settled
      job.succeed({
        bestMove: outcome.bestMove,
        ponder: outcome.ponder,
        lines: job.lines(),
        cancelled: job.cancelRequested,
      });
    } finally {
      this.#stopTimers.get(job)?.();
      this.#stopTimers.delete(job);
      job.searching = false;
      this.#active = null;
      this.#onBestMove = null;
    }
  }
}

function checkValue(spec: EngineOptionSpec, value: OptionValue | undefined): void {
  const bad = (why: string) => {
    throw new EngineError("invalid-option", `option "${spec.name}" ${why}`);
  };
  switch (spec.type) {
    case "button":
      if (value !== undefined) bad("is a button and takes no value");
      return;
    case "spin":
      if (typeof value !== "number" || !Number.isInteger(value)) bad("needs an integer");
      else if (value < spec.min || value > spec.max) {
        bad(`must be between ${spec.min} and ${spec.max}, got ${value}`);
      }
      return;
    case "check":
      if (typeof value !== "boolean") bad("needs true or false");
      return;
    case "combo":
      if (typeof value !== "string" || !spec.choices.includes(value)) {
        bad(`must be one of ${spec.choices.join(", ")}`);
      }
      return;
    case "string":
      if (typeof value !== "string") bad("needs a string");
      return;
  }
}

function deriveCapabilities(
  name: string,
  author: string,
  options: readonly EngineOptionSpec[],
): EngineCapabilities {
  const find = (n: string) => options.find((o) => o.name.toLowerCase() === n.toLowerCase());
  const spinMax = (n: string, fallback: number) => {
    const spec = find(n);
    return spec?.type === "spin" ? spec.max : fallback;
  };
  return {
    name,
    author,
    options,
    maxThreads: spinMax("Threads", 1),
    maxHashMb: spinMax("Hash", 0),
    maxMultiPv: spinMax("MultiPV", 1),
    nnue: find("Use NNUE") !== undefined || find("EvalFile") !== undefined,
    chess960: find("UCI_Chess960")?.type === "check",
    showWdl: find("UCI_ShowWDL")?.type === "check",
  };
}
