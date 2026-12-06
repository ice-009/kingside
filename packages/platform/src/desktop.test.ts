import { describe, expect, it } from "vitest";
import {
  DESKTOP_COMMANDS as C,
  createDesktopPlatform,
  type DesktopBridge,
  DESKTOP_EVENTS as E,
} from "./desktop.ts";
import { engineHub, userScript } from "./fake-native.test-helper.ts";
import type { Json } from "./ports.ts";
import { runPlatformContract } from "./testing/contract.ts";
import type { PlatformHarness } from "./testing/harness.ts";

/** A fake of the Rust side of apps/desktop: what #125 has to implement, in TypeScript. */
function fakeTauri() {
  const u = userScript();
  const kv = new Map<string, string>();
  const hub = engineHub();
  const listeners = new Map<string, Set<(payload: unknown) => void>>();
  const emit = (event: string, payload: unknown) => {
    for (const h of [...(listeners.get(event) ?? [])]) h(payload);
  };
  hub.onLine((id, line) => emit(E.engineLine, { id, line }));
  hub.onExit((id, error) => emit(E.engineExit, error === undefined ? { id } : { id, error }));
  const handlers: Record<string, (args: Record<string, Json>) => unknown> = {
    [C.kvGet]: ({ key }) => {
      const raw = kv.get(key as string);
      return raw === undefined
        ? { found: false, value: null }
        : { found: true, value: JSON.parse(raw) };
    },
    [C.kvSet]: ({ key, value }) => void kv.set(key as string, JSON.stringify(value)),
    [C.kvDelete]: ({ key }) => void kv.delete(key as string),
    [C.kvKeys]: () => [...kv.keys()],
    [C.engineStart]: () => hub.start(),
    [C.engineSend]: ({ id, line }) => hub.send(id as number, line as string),
    [C.engineStop]: ({ id }) => hub.stop(id as number),
    [C.openText]: () => u.picks.shift() ?? null,
    [C.saveText]: ({ name, text }) => {
      if (!(u.saveAnswers.shift() ?? true)) return false;
      u.saved.push({ name: name as string, text: text as string });
      return true;
    },
    [C.notifyPermission]: () => u.permission,
    [C.notifyRequest]: () => {
      if (u.permission === "prompt") u.permission = u.permissionAnswers.shift() ?? "denied";
      return u.permission;
    },
    [C.notifyShow]: (n) => void u.shown.push(n as { title: string; body?: string }),
    [C.updateCheck]: () => u.offered,
    [C.updateInstall]: () => void u.installs++,
  };
  const calls: string[] = [];
  const bridge: DesktopBridge = {
    async invoke<T>(command: string, args: Record<string, Json> = {}) {
      calls.push(command);
      const handler = handlers[command];
      if (handler === undefined) throw new Error(`unknown command ${command}`);
      // A real IPC round trip serialises both ways.
      return JSON.parse(JSON.stringify(handler(JSON.parse(JSON.stringify(args))) ?? null)) as T;
    },
    async listen<T>(event: string, handler: (payload: T) => void) {
      const set = listeners.get(event) ?? new Set();
      listeners.set(event, set);
      const h = handler as (payload: unknown) => void;
      set.add(h);
      return () => void set.delete(h);
    },
  };
  return { u, hub, emit, calls, bridge };
}

function desktopHarness(): PlatformHarness & { fake: ReturnType<typeof fakeTauri> } {
  const fake = fakeTauri();
  const { u } = fake;
  return {
    fake,
    platform: createDesktopPlatform(fake.bridge),
    queuePick: (f) => u.picks.push(f),
    queueSaveAnswer: (c) => u.saveAnswers.push(c),
    saved: () => u.saved,
    queuePermissionAnswer: (a) => u.permissionAnswers.push(a),
    shown: () => u.shown,
    queueShareAnswer: (a) => u.shareAnswers.push(a),
    shared: () => u.shared,
    vibrations: () => u.vibrations,
    openLink: (url) => fake.emit(E.deepLink, { url }),
    offerUpdate: (info) => (u.offered = info),
    installs: () => u.installs,
  };
}

runPlatformContract("desktop (Tauri bridge)", desktopHarness);

describe("desktop engine transport", () => {
  it("replays the banner the engine printed before its id was known", async () => {
    const h = desktopHarness();
    const transport = await h.platform.engine.connect();
    const lines: string[] = [];
    transport.onLine((line) => lines.push(line));
    expect(lines[0]).toMatch(/^Stockfish/);
    await transport.close();
  });

  it("ignores other engines' lines, and closes with the error when its engine exits", async () => {
    const h = desktopHarness();
    const a = await h.platform.engine.connect();
    const b = await h.platform.engine.connect();
    const linesA: string[] = [];
    a.onLine((l) => linesA.push(l));
    b.send("uci");
    await new Promise((r) => setTimeout(r, 10));
    expect(linesA.some((l) => l === "uciok")).toBe(false);
    const closed = new Promise<Error | undefined>((resolve) => a.onClose(resolve));
    h.fake.hub.crash(1, "sidecar exited with code 9");
    expect((await closed)?.message).toBe("sidecar exited with code 9");
    a.send("isready"); // a closed transport ignores sends
    await b.close();
    await b.close(); // idempotent
  });

  it("wraps a failed start in a PlatformError", async () => {
    const h = desktopHarness();
    const bridge = {
      ...h.fake.bridge,
      invoke: async () => Promise.reject(new Error("no sidecar")),
    };
    await expect(createDesktopPlatform(bridge).engine.connect()).rejects.toMatchObject({
      code: "failed",
    });
  });
});
