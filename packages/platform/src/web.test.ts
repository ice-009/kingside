import { describe, expect, it, vi } from "vitest";
import { userScript } from "./fake-native.test-helper.ts";
import { PlatformError } from "./ports.ts";
import { runPlatformContract } from "./testing/contract.ts";
import type { PlatformHarness } from "./testing/harness.ts";
import { browserEnv, createWebPlatform, type WebEnv } from "./web.ts";

function fakeStorage(seed: Record<string, string> = {}) {
  const map = new Map(Object.entries(seed));
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    key: (i: number) => [...map.keys()][i] ?? null,
    get length() {
      return map.size;
    },
  };
}

const MS_TO_STRENGTH = { 10: "light", 20: "medium", 35: "heavy" } as const;

function webHarness(features: { rich: boolean; storage?: WebEnv["storage"] }): PlatformHarness {
  const u = userScript();
  const env: WebEnv = {
    storage: features.storage === undefined ? fakeStorage() : features.storage,
    pickFile: async () => {
      const file = u.picks.shift() ?? null;
      return file && { name: file.name, text: async () => file.text };
    },
    download: (name, text) => void u.saved.push({ name, text }),
    notifications: features.rich
      ? {
          permission: () => (u.permission === "prompt" ? "default" : u.permission),
          requestPermission: async () => {
            if (u.permission === "prompt") u.permission = u.permissionAnswers.shift() ?? "denied";
            return u.permission === "prompt" ? "default" : u.permission;
          },
          show: (title, body) =>
            void u.shown.push(body === undefined ? { title } : { title, body }),
        }
      : null,
    share: features.rich
      ? async (data) => {
          if ((u.shareAnswers.shift() ?? "shared") === "cancelled")
            throw new DOMException("dismissed", "AbortError");
          u.shared.push(data);
        }
      : null,
    vibrate: features.rich
      ? (ms) => {
          u.vibrations.push(MS_TO_STRENGTH[ms as 10 | 20 | 35]);
          return true;
        }
      : null,
  };
  return {
    platform: createWebPlatform(env),
    queuePick: (f) => u.picks.push(f),
    queueSaveAnswer: (c) => u.saveAnswers.push(c),
    saved: () => u.saved,
    queuePermissionAnswer: (a) => u.permissionAnswers.push(a),
    shown: () => u.shown,
    queueShareAnswer: (a) => u.shareAnswers.push(a),
    shared: () => u.shared,
    vibrations: () => u.vibrations,
    installs: () => u.installs,
  };
}

runPlatformContract("web, modern browser", () => webHarness({ rich: true }));
runPlatformContract("web, no share/vibrate/notifications, storage blocked", () =>
  webHarness({ rich: false, storage: null }),
);

describe("createWebPlatform", () => {
  it("namespaces its keys and ignores other apps' localStorage", async () => {
    const storage = fakeStorage({ "other-app": "1" });
    const { platform } = webHarness({ rich: true, storage });
    await platform.storage.set("theme", "dark");
    expect(storage.map.get("kingside:theme")).toBe('"dark"');
    expect(await platform.storage.keys()).toEqual(["theme"]);
  });

  it("turns a share failure that is not a cancel into a PlatformError", async () => {
    const env = { ...webEnvStub(), share: async () => Promise.reject(new TypeError("bad url")) };
    await expect(createWebPlatform(env).share.share({ url: "x" })).rejects.toMatchObject({
      code: "failed",
    });
  });

  it("has no engine until #82", async () => {
    const platform = createWebPlatform(webEnvStub());
    await expect(platform.engine.connect()).rejects.toBeInstanceOf(PlatformError);
  });
});

function webEnvStub(): WebEnv {
  return {
    storage: null,
    pickFile: async () => null,
    download: () => {},
    notifications: null,
    share: null,
    vibrate: null,
  };
}

describe("browserEnv (the real browser APIs, in happy-dom)", () => {
  it("picks a file through a file input, and resolves null on cancel", async () => {
    const env = browserEnv();
    const inputs: HTMLInputElement[] = [];
    const create = document.createElement.bind(document);
    const spy = vi.spyOn(document, "createElement").mockImplementation((tag: string) => {
      const el = create(tag);
      if (tag === "input") {
        inputs.push(el as HTMLInputElement);
        vi.spyOn(el as HTMLInputElement, "click").mockImplementation(() => {});
      }
      return el;
    });
    const cancelled = env.pickFile(".pgn");
    inputs[0]?.dispatchEvent(new Event("cancel"));
    expect(await cancelled).toBeNull();
    expect(inputs[0]?.accept).toBe(".pgn");

    const picked = env.pickFile(".pgn");
    const file = new File(["1. e4 *"], "g.pgn");
    Object.defineProperty(inputs[1], "files", { value: [file] });
    inputs[1]?.dispatchEvent(new Event("change"));
    expect(await (await picked)?.text()).toBe("1. e4 *");
    spy.mockRestore();
  });

  it("downloads through an object URL and an anchor with the file name", () => {
    const env = browserEnv();
    const clicks: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicks.push(this.download);
    });
    const url = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:x");
    env.download("game.pgn", "1. e4 *", "application/x-chess-pgn");
    expect(clicks).toEqual(["game.pgn"]);
    click.mockRestore();
    url.mockRestore();
  });

  it("reports missing APIs as null, and blocked storage as null", () => {
    const blocked = Object.create(window, {
      localStorage: {
        get() {
          throw new DOMException("blocked", "SecurityError");
        },
      },
      navigator: { value: {} },
    }) as Window & typeof globalThis;
    const env = browserEnv(blocked);
    expect(env.storage).toBeNull();
    expect(env.share).toBeNull();
    expect(env.vibrate).toBeNull();
  });
});
