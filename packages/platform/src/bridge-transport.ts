import { PlatformError, type Transport, type Unsubscribe } from "./ports.ts";

/**
 * An engine `Transport` over a message bridge that can host several engines at once (a Tauri
 * sidecar per engine, a Capacitor plugin instance per engine), so every line carries the
 * engine's id. Lines can arrive before `start` tells us our id (Stockfish prints a banner as soon
 * as it starts), so they are buffered until then.
 */
export interface EngineBridge {
  /** Subscribe to lines and exits of all engines. Resolves once the subscription is live. */
  listen(
    onLine: (id: number, line: string) => void,
    onExit: (id: number, error?: string) => void,
  ): Promise<Unsubscribe>;
  start(): Promise<number>;
  send(id: number, line: string): Promise<void>;
  stop(id: number): Promise<void>;
}

export async function connectBridgeEngine(bridge: EngineBridge): Promise<Transport> {
  const lineHandlers = new Set<(line: string) => void>();
  const closeHandlers = new Set<(error?: Error) => void>();
  const early: [number, string][] = [];
  let id: number | null = null;
  let closed = false;
  const finish = (error?: Error) => {
    if (closed) return;
    closed = true;
    unlisten();
    for (const h of [...closeHandlers]) h(error);
  };
  const unlisten = await bridge.listen(
    (from, line) => {
      if (id === null) early.push([from, line]);
      else if (from === id) for (const h of [...lineHandlers]) h(line);
    },
    (from, error) => {
      if (from === id) finish(error === undefined ? undefined : new Error(error));
    },
  );
  try {
    id = await bridge.start();
  } catch (cause) {
    unlisten();
    throw new PlatformError("failed", "The engine did not start", { cause });
  }
  const own = id;
  return {
    send(line) {
      if (closed) return;
      bridge
        .send(own, line)
        .catch((cause: unknown) =>
          finish(cause instanceof Error ? cause : new Error(String(cause))),
        );
    },
    onLine(handler) {
      lineHandlers.add(handler);
      // Replay what this engine said before anyone was listening (e.g. its banner).
      for (const [from, line] of early.splice(0)) if (from === own) handler(line);
      return () => void lineHandlers.delete(handler);
    },
    onClose(handler) {
      closeHandlers.add(handler);
      return () => void closeHandlers.delete(handler);
    },
    async close() {
      if (closed) return;
      finish();
      await bridge.stop(own);
    },
  };
}
