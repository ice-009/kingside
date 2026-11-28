import type { FastifyBaseLogger } from "fastify";

export interface ClosableServer {
  close(): Promise<unknown>;
  log: FastifyBaseLogger;
}

export interface ShutdownOptions {
  timeoutMs: number;
  /** Injected so tests can observe the exit code instead of killing the test runner. */
  exit: (code: number) => void;
}

/**
 * Returns an idempotent `shutdown(signal)` function.
 *
 * `server.close()` stops accepting new connections, lets in-flight requests finish
 * and runs `onClose` hooks (where DB pools and queues will be closed). A timer
 * bounds the wait: if a request never finishes we exit non-zero rather than let the
 * orchestrator SIGKILL us mid-write.
 */
export function createShutdown(server: ClosableServer, options: ShutdownOptions) {
  let started: Promise<void> | undefined;

  return function shutdown(signal: string): Promise<void> {
    if (started) return started; // A second SIGTERM must not start a second close.
    server.log.info({ signal }, "shutdown started, draining in-flight requests");

    const timer = setTimeout(() => {
      server.log.error({ timeoutMs: options.timeoutMs }, "shutdown timed out, forcing exit");
      options.exit(1);
    }, options.timeoutMs);
    // The timer must not keep the process alive once close() finishes.
    timer.unref();

    started = server.close().then(
      () => {
        clearTimeout(timer);
        server.log.info("shutdown complete");
        options.exit(0);
      },
      (error: unknown) => {
        clearTimeout(timer);
        server.log.error({ err: error }, "shutdown failed");
        options.exit(1);
      },
    );
    return started;
  };
}
