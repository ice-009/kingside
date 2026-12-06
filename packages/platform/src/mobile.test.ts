import { describe, expect, it } from "vitest";
import { engineHub, userScript } from "./fake-native.test-helper.ts";
import { createMobilePlatform, type MobilePlugins } from "./mobile.ts";
import { runPlatformContract } from "./testing/contract.ts";
import type { PlatformHarness } from "./testing/harness.ts";

/** Fakes of the Capacitor plugins apps/mobile (#280) will pass in. */
function fakeCapacitor() {
  const u = userScript();
  const prefs = new Map<string, string>();
  const hub = engineHub();
  let openUrl: (e: { url: string }) => void = () => {};
  const handle = (off: () => void) => ({ remove: async () => off() });
  const plugins: MobilePlugins = {
    preferences: {
      get: async ({ key }) => ({ value: prefs.get(key) ?? null }),
      set: async ({ key, value }) => void prefs.set(key, value),
      remove: async ({ key }) => void prefs.delete(key),
      keys: async () => ({ keys: [...prefs.keys()] }),
    },
    share: {
      share: async (data) => {
        if ((u.shareAnswers.shift() ?? "shared") === "cancelled") throw new Error("Share canceled");
        u.shared.push(data);
      },
    },
    haptics: {
      impact: async ({ style }) =>
        void u.vibrations.push(style.toLowerCase() as "light" | "medium" | "heavy"),
    },
    notifications: {
      checkPermissions: async () => ({ display: u.permission }),
      requestPermissions: async () => {
        if (u.permission === "prompt") u.permission = u.permissionAnswers.shift() ?? "denied";
        return { display: u.permission };
      },
      schedule: async ({ notifications }) => {
        for (const { title, body } of notifications)
          u.shown.push(body === "" ? { title } : { title, body });
      },
    },
    app: {
      addListener: async (_event, handler) => {
        openUrl = handler;
        return handle(() => (openUrl = () => {}));
      },
    },
    files: {
      pickText: async () => u.picks.shift() ?? null,
      saveText: async ({ name, text }) => {
        const saved = u.saveAnswers.shift() ?? true;
        if (saved) u.saved.push({ name, text });
        return { saved };
      },
    },
    engine: {
      start: async () => ({ id: hub.start() }),
      send: async ({ id, line }) => hub.send(id, line),
      stop: async ({ id }) => hub.stop(id),
      addListener: (async (event: "line" | "exit", handler: (e: never) => void) =>
        handle(
          event === "line"
            ? hub.onLine((id, line) => handler({ id, line } as never))
            : hub.onExit((id, error) => handler({ id, error } as never)),
        )) as MobilePlugins["engine"]["addListener"],
    },
  };
  return { u, plugins, openLink: (url: string) => openUrl({ url }) };
}

function mobileHarness(): PlatformHarness {
  const { u, plugins, openLink } = fakeCapacitor();
  return {
    platform: createMobilePlatform(plugins),
    queuePick: (f) => u.picks.push(f),
    queueSaveAnswer: (c) => u.saveAnswers.push(c),
    saved: () => u.saved,
    queuePermissionAnswer: (a) => u.permissionAnswers.push(a),
    shown: () => u.shown,
    queueShareAnswer: (a) => u.shareAnswers.push(a),
    shared: () => u.shared,
    vibrations: () => u.vibrations,
    openLink,
    installs: () => u.installs,
  };
}

runPlatformContract("mobile (Capacitor plugins)", mobileHarness);

describe("createMobilePlatform", () => {
  it("reads Android's prompt-with-rationale as prompt", async () => {
    const { plugins } = fakeCapacitor();
    const platform = createMobilePlatform({
      ...plugins,
      notifications: {
        ...plugins.notifications,
        checkPermissions: async () => ({ display: "prompt-with-rationale" }),
      },
    });
    expect(await platform.notifier.permission()).toBe("prompt");
  });
});
