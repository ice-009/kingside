// The desktop adapter: every port becomes a Tauri command or event. This package never imports
// `@tauri-apps/api`; apps/desktop (#125) passes in a `DesktopBridge` built from Tauri's `invoke`
// and `listen`, so the web bundle never contains Tauri code and these mappings are testable with
// a fake bridge. DESKTOP_COMMANDS is the contract the Rust side must implement.
import { connectBridgeEngine } from "./bridge-transport.ts";
import { createEmitter, type Platform } from "./platform.ts";
import type { Json, Permission, TextFile, Unsubscribe, UpdateInfo } from "./ports.ts";

/** The two Tauri primitives the adapter needs. `listen` delivers the event's payload. */
export interface DesktopBridge {
  invoke<T>(command: string, args?: Record<string, Json>): Promise<T>;
  listen<T>(event: string, handler: (payload: T) => void): Promise<Unsubscribe>;
}

/** Commands (`invoke`) and events (`listen`) the Rust side of apps/desktop must provide. */
export const DESKTOP_COMMANDS = {
  kvGet: "kv_get", // { key } -> { found: boolean, value: Json }
  kvSet: "kv_set", // { key, value }
  kvDelete: "kv_delete", // { key }
  kvKeys: "kv_keys", // -> string[]
  engineStart: "engine_start", // -> engine id (number); spawns the Stockfish sidecar
  engineSend: "engine_send", // { id, line }
  engineStop: "engine_stop", // { id }
  openText: "dialog_open_text", // { extensions } -> TextFile | null
  saveText: "dialog_save_text", // { name, text, mimeType } -> boolean
  notifyPermission: "notify_permission", // -> Permission
  notifyRequest: "notify_request", // -> Permission
  notifyShow: "notify_show", // { title, body? }
  updateCheck: "update_check", // -> UpdateInfo | null  (#177)
  updateInstall: "update_install",
} as const;

export const DESKTOP_EVENTS = {
  engineLine: "engine://line", // { id, line }
  engineExit: "engine://exit", // { id, error? }
  deepLink: "deep-link://open", // { url }: kingside:// links and .pgn files opened with the app
} as const;

const C = DESKTOP_COMMANDS;

export function createDesktopPlatform(bridge: DesktopBridge): Platform {
  const links = createEmitter<string>();
  // Subscribed once for the app's lifetime; the subscription promise is not awaited because a
  // link can only arrive after startup has finished.
  void bridge.listen<{ url: string }>(DESKTOP_EVENTS.deepLink, ({ url }) => links.emit(url));

  return {
    kind: "desktop",
    capabilities: {
      hasEngine: true,
      hasNativeEngine: true,
      hasFileSystem: true,
      canInstallUpdate: true,
      canShare: false,
      canVibrate: false,
      canNotify: true,
    },
    storage: {
      get: async (key) => {
        const { found, value } = await bridge.invoke<{ found: boolean; value: Json }>(C.kvGet, {
          key,
        });
        return found ? value : undefined;
      },
      set: (key, value) => bridge.invoke(C.kvSet, { key, value }),
      delete: (key) => bridge.invoke(C.kvDelete, { key }),
      keys: async () => (await bridge.invoke<string[]>(C.kvKeys)).sort(),
    },
    engine: {
      available: true,
      connect: () =>
        connectBridgeEngine({
          listen: async (onLine, onExit) => {
            const offLine = await bridge.listen<{ id: number; line: string }>(
              DESKTOP_EVENTS.engineLine,
              (e) => onLine(e.id, e.line),
            );
            const offExit = await bridge.listen<{ id: number; error?: string }>(
              DESKTOP_EVENTS.engineExit,
              (e) => onExit(e.id, e.error),
            );
            return () => {
              offLine();
              offExit();
            };
          },
          start: () => bridge.invoke<number>(C.engineStart),
          send: (id, line) => bridge.invoke(C.engineSend, { id, line }),
          stop: (id) => bridge.invoke(C.engineStop, { id }),
        }),
    },
    files: {
      openText: ({ extensions }) =>
        bridge.invoke<TextFile | null>(C.openText, { extensions: [...extensions] }),
      saveText: ({ name, text, mimeType }) =>
        bridge.invoke<boolean>(C.saveText, { name, text, mimeType }),
    },
    notifier: {
      permission: () => bridge.invoke<Permission>(C.notifyPermission),
      requestPermission: () => bridge.invoke<Permission>(C.notifyRequest),
      notify: async ({ title, body }) => {
        if ((await bridge.invoke<Permission>(C.notifyPermission)) !== "granted") return false;
        await bridge.invoke(C.notifyShow, body === undefined ? { title } : { title, body });
        return true;
      },
    },
    share: { share: async () => "unsupported" },
    deepLinks: { subscribe: links.subscribe },
    haptics: { impact: async () => {} },
    updater: {
      check: () => bridge.invoke<UpdateInfo | null>(C.updateCheck),
      install: () => bridge.invoke(C.updateInstall),
    },
  };
}
