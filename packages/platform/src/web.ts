// The web adapter, split in two (the "humble object" pattern):
// - `createWebPlatform(env)` holds every decision (what "cancelled" means, which keys belong to
//   us, how strong a vibration is) and is tested through the contract suite with a fake `env`.
// - `browserEnv()` is the thin, nearly logic-free wrapper around the real browser APIs. It is
//   the only code here that touches `window`, and it is small enough to check by reading.
import { cloneJson, createEmitter, type Platform } from "./platform.ts";
import {
  type ImpactStrength,
  type Json,
  type Permission,
  PlatformError,
  type ShareData,
  type TextFile,
} from "./ports.ts";

/** The browser APIs the web adapter uses, each optional where browsers differ. */
export interface WebEnv {
  /** `localStorage`, or null when the browser blocks it (some private modes). */
  readonly storage: Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length"> | null;
  /** Shows a file picker; null when the user cancels. */
  pickFile(accept: string): Promise<{ readonly name: string; text(): Promise<string> } | null>;
  /** Starts a browser download. Browsers do not report whether the user kept it. */
  download(name: string, text: string, mimeType: string): void;
  readonly notifications: {
    permission(): NotificationPermission;
    requestPermission(): Promise<NotificationPermission>;
    show(title: string, body: string | undefined): void;
  } | null;
  readonly share: ((data: ShareData) => Promise<void>) | null;
  readonly vibrate: ((ms: number) => boolean) | null;
}

const PREFIX = "kingside:";
const VIBRATION_MS: Record<ImpactStrength, number> = { light: 10, medium: 20, heavy: 35 };
const toPermission = (p: NotificationPermission): Permission => (p === "default" ? "prompt" : p);

export function createWebPlatform(env: WebEnv = browserEnv()): Platform {
  // Without localStorage, settings still work for this tab: a Map, lost on reload.
  const fallback = new Map<string, string>();
  const store = env.storage ?? {
    getItem: (k: string) => fallback.get(k) ?? null,
    setItem: (k: string, v: string) => void fallback.set(k, v),
    removeItem: (k: string) => void fallback.delete(k),
  };
  const ownKeys = (): string[] => {
    if (env.storage === null) return [...fallback.keys()];
    const keys: string[] = [];
    for (let i = 0; i < env.storage.length; i++) {
      const key = env.storage.key(i);
      if (key?.startsWith(PREFIX)) keys.push(key);
    }
    return keys;
  };
  const { notifications, share, vibrate } = env;

  return {
    kind: "web",
    capabilities: {
      hasEngine: false, // Stockfish WASM in a worker arrives with #82
      hasNativeEngine: false,
      hasFileSystem: false,
      canInstallUpdate: false, // the service worker updates the web app
      canShare: share !== null,
      canVibrate: vibrate !== null,
      canNotify: notifications !== null,
    },
    storage: {
      get: async (key) => {
        const raw = store.getItem(PREFIX + key);
        return raw === null ? undefined : (JSON.parse(raw) as Json);
      },
      set: async (key, value) => store.setItem(PREFIX + key, JSON.stringify(value)),
      delete: async (key) => store.removeItem(PREFIX + key),
      keys: async () =>
        ownKeys()
          .map((k) => k.slice(PREFIX.length))
          .sort(),
    },
    engine: {
      available: false,
      connect: () => Promise.reject(new PlatformError("unsupported", "No web engine yet (#82)")),
    },
    files: {
      openText: async ({ extensions }) => {
        const file = await env.pickFile(extensions.join(","));
        return file === null ? null : { name: file.name, text: await file.text() };
      },
      saveText: async ({ name, text, mimeType }: TextFile & { mimeType: string }) => {
        env.download(name, text, mimeType);
        return true;
      },
    },
    notifier: {
      permission: async () => (notifications ? toPermission(notifications.permission()) : "denied"),
      requestPermission: async () =>
        notifications ? toPermission(await notifications.requestPermission()) : "denied",
      notify: async ({ title, body }) => {
        if (notifications?.permission() !== "granted") return false;
        notifications.show(title, body);
        return true;
      },
    },
    share: {
      share: async (data) => {
        if (share === null) return "unsupported";
        try {
          await share(cloneJson(data));
          return "shared";
        } catch (error) {
          // The Web Share API rejects with AbortError when the user dismisses the sheet.
          if (error instanceof Error && error.name === "AbortError") return "cancelled";
          throw new PlatformError("failed", "Sharing failed", { cause: error });
        }
      },
    },
    deepLinks: { subscribe: createEmitter<string>().subscribe },
    haptics: {
      impact: async (strength) => {
        vibrate?.(VIBRATION_MS[strength]);
      },
    },
    updater: {
      check: async () => null,
      install: () => Promise.reject(new PlatformError("unsupported", "The web app updates itself")),
    },
  };
}

/** The real browser behind `WebEnv`. Every line here is a direct call into a browser API. */
export function browserEnv(win: Window & typeof globalThis = window): WebEnv {
  let storage: Storage | null = null;
  try {
    storage = win.localStorage; // throws a SecurityError when storage is blocked
  } catch {
    storage = null;
  }
  const NotificationApi = "Notification" in win ? win.Notification : null;
  const nav = win.navigator;
  return {
    storage,
    pickFile: (accept) =>
      new Promise((resolve) => {
        const input = win.document.createElement("input");
        input.type = "file";
        input.accept = accept;
        input.addEventListener("change", () => resolve(input.files?.[0] ?? null), { once: true });
        input.addEventListener("cancel", () => resolve(null), { once: true });
        input.click();
      }),
    download: (name, text, mimeType) => {
      const url = win.URL.createObjectURL(new win.Blob([text], { type: mimeType }));
      const a = win.document.createElement("a");
      a.href = url;
      a.download = name;
      a.click();
      win.setTimeout(() => win.URL.revokeObjectURL(url), 0);
    },
    notifications: NotificationApi && {
      permission: () => NotificationApi.permission,
      requestPermission: () => NotificationApi.requestPermission(),
      show: (title, body) => void new NotificationApi(title, body === undefined ? {} : { body }),
    },
    share: typeof nav.share === "function" ? (data) => nav.share(data) : null,
    vibrate: typeof nav.vibrate === "function" ? (ms) => nav.vibrate(ms) : null,
  };
}
