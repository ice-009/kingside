/** Why an engine operation failed. Stable codes let callers branch without parsing messages. */
export type EngineErrorCode =
  /** The engine did not answer within the allowed time (handshake, fence or stop). */
  | "timeout"
  /** The caller aborted the operation through an `AbortSignal`. */
  | "aborted"
  /** The transport closed or crashed (worker terminated, sidecar exited). */
  | "closed"
  /** The engine was used before `init()` finished, or after `quit()`. */
  | "not-ready"
  /** `setOption` named an option the engine did not advertise. */
  | "unknown-option"
  /** `setOption` value is the wrong type or outside the advertised range. */
  | "invalid-option"
  /** A request field is unusable (non-positive limit, newline in a command argument...). */
  | "invalid-argument";

/** The one error type the `Engine` interface throws, so adapters fail the same way everywhere. */
export class EngineError extends Error {
  readonly code: EngineErrorCode;

  constructor(code: EngineErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "EngineError";
    this.code = code;
  }
}
