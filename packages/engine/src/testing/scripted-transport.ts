import type { Transport, Unsubscribe } from "../transport.ts";

type Reply = readonly string[] | ((line: string) => readonly string[]);

interface Rule {
  readonly when: string | RegExp | ((line: string) => boolean);
  readonly reply: Reply;
  remaining: number;
}

function matches(when: Rule["when"], line: string): boolean {
  if (typeof when === "string") return line === when;
  if (typeof when === "function") return when(line);
  return when.test(line);
}

/**
 * A transport whose engine side is a script. Each rule says "when the engine receives a line like
 * this, answer with these lines". Replies are delivered synchronously (before `send` returns),
 * which is the harshest timing for the code under test: any listener registered *after* the send
 * would miss the answer. Use {@link emit} to inject lines at arbitrary times (a late `bestmove`,
 * garbage, a mid-search `info`), and {@link crash} to simulate the process dying.
 */
export class ScriptedTransport implements Transport {
  /** Every line sent to the engine, in order. */
  readonly sent: string[] = [];
  closed = false;
  private readonly rules: Rule[] = [];
  private readonly lineHandlers = new Set<(line: string) => void>();
  private readonly closeHandlers = new Set<(error?: Error) => void>();

  /** Adds a rule. `times` limits how often it fires (default: always). First match wins. */
  on(when: Rule["when"], reply: Reply, times = Number.POSITIVE_INFINITY): this {
    this.rules.push({ when, reply, remaining: times });
    return this;
  }

  /** Scripts the standard `uci` and `isready` answers of a small engine. */
  withHandshake(options: readonly string[] = []): this {
    return this.on(
      "uci",
      ["id name ScriptFish 1", "id author Kingside", ...options, "uciok"],
      1,
    ).on("isready", ["readyok"]);
  }

  send(line: string): void {
    this.sent.push(line);
    const rule = this.rules.find((r) => r.remaining > 0 && matches(r.when, line));
    if (rule === undefined) return;
    rule.remaining -= 1;
    const lines = typeof rule.reply === "function" ? rule.reply(line) : rule.reply;
    this.emit(...lines);
  }

  /** Delivers engine lines to the listener, as if the engine had printed them. */
  emit(...lines: string[]): void {
    for (const line of lines) for (const handler of [...this.lineHandlers]) handler(line);
  }

  /** Simulates the worker or process dying. */
  crash(error: Error = new Error("engine crashed")): void {
    this.closed = true;
    for (const handler of [...this.closeHandlers]) handler(error);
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
    this.closed = true;
  }
}
