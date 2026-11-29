import { describe, expect, it, vi } from "vitest";
import { buildServer } from "./server.ts";
import { createShutdown } from "./shutdown.ts";
import { testConfig } from "./test-helpers.ts";

/**
 * A server with one slow route. `started` resolves once the handler is running, so
 * tests can send the shutdown signal while a request is genuinely in flight instead
 * of guessing with a sleep (a fixed sleep was flaky on loaded CI runners, #384).
 */
function slowServer(delayMs: number) {
  let markStarted: () => void = () => {};
  const started = new Promise<void>((resolve) => {
    markStarted = resolve;
  });
  const app = buildServer(testConfig(), {
    modules: [
      async (v1) => {
        v1.get("/slow", async () => {
          markStarted();
          await new Promise((resolve) => setTimeout(resolve, delayMs));
          return { done: true };
        });
      },
    ],
  });
  return { app, started };
}

describe("createShutdown", () => {
  it("closes the server and exits 0", async () => {
    const app = buildServer(testConfig());
    await app.ready();
    const exit = vi.fn();
    await createShutdown(app, { timeoutMs: 5_000, exit })("SIGTERM");
    expect(exit).toHaveBeenCalledExactlyOnceWith(0);
    expect(app.server.listening).toBe(false);
  });

  it("lets an in-flight request finish before exiting", async () => {
    const { app, started } = slowServer(200);
    const address = await app.listen({ host: "127.0.0.1", port: 0 });
    const exit = vi.fn();

    const inFlight = fetch(`${address}/v1/slow`);
    await started; // the handler is running, so the request is in flight
    const closing = createShutdown(app, { timeoutMs: 5_000, exit })("SIGTERM");

    const response = await inFlight;
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ done: true });
    await closing;
    expect(exit).toHaveBeenCalledExactlyOnceWith(0);
  });

  it("forces a non-zero exit when draining takes too long", async () => {
    const { app, started } = slowServer(1_000);
    const address = await app.listen({ host: "127.0.0.1", port: 0 });
    const exit = vi.fn();

    const inFlight = fetch(`${address}/v1/slow`).catch(() => undefined);
    await started;
    const closing = createShutdown(app, { timeoutMs: 100, exit })("SIGTERM");

    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(1), { timeout: 2_000 });
    await closing;
    await inFlight;
  });

  it("ignores a second signal while shutting down", async () => {
    const app = buildServer(testConfig());
    await app.ready();
    const close = vi.spyOn(app, "close");
    const exit = vi.fn();
    const shutdown = createShutdown(app, { timeoutMs: 5_000, exit });
    await Promise.all([shutdown("SIGTERM"), shutdown("SIGINT")]);
    expect(close).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledTimes(1);
  });

  it("exits 1 when close() fails", async () => {
    const exit = vi.fn();
    const log = { info: vi.fn(), error: vi.fn() };
    const failing = {
      close: () => Promise.reject(new Error("pool refused to close")),
      log: log as never,
    };
    await createShutdown(failing, { timeoutMs: 5_000, exit })("SIGTERM");
    expect(exit).toHaveBeenCalledExactlyOnceWith(1);
  });
});
