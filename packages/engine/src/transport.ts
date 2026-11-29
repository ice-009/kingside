export type Unsubscribe = () => void;

/**
 * The only thing an engine backend has to provide: send a line, receive lines. A Web Worker
 * adapter wraps `postMessage`, a Tauri adapter wraps sidecar stdin/stdout events, a Capacitor
 * adapter wraps plugin calls and listeners. Everything above (handshake, search state machine,
 * cancellation) is shared in `UciEngine`.
 *
 * Contract for implementers:
 * - `send` takes one command without a trailing newline and must not throw for a live transport.
 * - `onLine` delivers one complete engine line at a time, in order, without a line terminator.
 *   Byte streams must be reassembled first: use {@link LineSplitter}.
 * - `onClose` fires once when the engine can no longer be reached, with the cause if known.
 * - `close` releases the worker or process. It is idempotent.
 */
export interface Transport {
  send(line: string): void;
  onLine(handler: (line: string) => void): Unsubscribe;
  onClose(handler: (error?: Error) => void): Unsubscribe;
  close(): void | Promise<void>;
}

/**
 * Turns arbitrary chunks of text (stdout reads) into whole lines. Handles `\n`, `\r\n`, lone `\r`,
 * and a line split across chunks. Empty lines are dropped, as UCI ignores them.
 */
export class LineSplitter {
  private pending = "";

  /** Feeds a chunk and returns the lines it completed. */
  push(chunk: string): string[] {
    const parts = (this.pending + chunk).split(/\r\n|\n|\r/);
    this.pending = parts.pop() ?? "";
    return parts.filter((line) => line.length > 0);
  }

  /** Returns any unterminated tail (for example when the process exits mid-line). */
  flush(): string[] {
    const rest = this.pending;
    this.pending = "";
    return rest.length > 0 ? [rest] : [];
  }
}
