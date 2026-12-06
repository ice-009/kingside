// The mobile adapter: every port becomes a Capacitor plugin call. Like the desktop adapter it
// imports nothing native; apps/mobile (#280) passes the plugin objects in. The official plugins
// are typed here by the slice we use (their real objects satisfy these shapes structurally);
// `files` and `engine` are Kingside's own native plugins, specified by these interfaces.
import { connectBridgeEngine } from "./bridge-transport.ts";
import { createEmitter, type Platform } from "./platform.ts";
import {
  type ImpactStrength,
  type Json,
  type Permission,
  PlatformError,
  type ShareData,
  type TextFile,
} from "./ports.ts";

interface ListenerHandle {
  remove(): Promise<void>;
}

/** Capacitor's permission states map onto ours; the `prompt-with-rationale` variant is Android's. */
type PermissionState = "granted" | "denied" | "prompt" | "prompt-with-rationale";

export interface MobilePlugins {
  /** `@capacitor/preferences` */
  readonly preferences: {
    get(options: { key: string }): Promise<{ value: string | null }>;
    set(options: { key: string; value: string }): Promise<void>;
    remove(options: { key: string }): Promise<void>;
    keys(): Promise<{ keys: string[] }>;
  };
  /** `@capacitor/share`. Rejects when the user dismisses the sheet. */
  readonly share: { share(options: ShareData): Promise<unknown> };
  /** `@capacitor/haptics` */
  readonly haptics: { impact(options: { style: "LIGHT" | "MEDIUM" | "HEAVY" }): Promise<void> };
  /** `@capacitor/local-notifications` */
  readonly notifications: {
    checkPermissions(): Promise<{ display: PermissionState }>;
    requestPermissions(): Promise<{ display: PermissionState }>;
    schedule(options: {
      notifications: { id: number; title: string; body: string }[];
    }): Promise<unknown>;
  };
  /** `@capacitor/app`: `appUrlOpen` fires for `kingside://` links. */
  readonly app: {
    addListener(
      event: "appUrlOpen",
      handler: (e: { url: string }) => void,
    ): Promise<ListenerHandle>;
  };
  /** Kingside plugin: system document picker and save sheet (#280). */
  readonly files: {
    pickText(options: { extensions: string[] }): Promise<TextFile | null>;
    saveText(options: TextFile & { mimeType: string }): Promise<{ saved: boolean }>;
  };
  /** Kingside plugin: native Stockfish (#284, #287), one instance per id. */
  readonly engine: {
    start(): Promise<{ id: number }>;
    send(options: { id: number; line: string }): Promise<void>;
    stop(options: { id: number }): Promise<void>;
    addListener(
      event: "line",
      handler: (e: { id: number; line: string }) => void,
    ): Promise<ListenerHandle>;
    addListener(
      event: "exit",
      handler: (e: { id: number; error?: string }) => void,
    ): Promise<ListenerHandle>;
  };
}

const STYLE = { light: "LIGHT", medium: "MEDIUM", heavy: "HEAVY" } as const satisfies Record<
  ImpactStrength,
  string
>;
const toPermission = (p: PermissionState): Permission =>
  p === "prompt-with-rationale" ? "prompt" : p;

export function createMobilePlatform(plugins: MobilePlugins): Platform {
  const { preferences, notifications, engine } = plugins;
  const links = createEmitter<string>();
  void plugins.app.addListener("appUrlOpen", ({ url }) => links.emit(url));
  let notificationId = 0;

  return {
    kind: "mobile",
    capabilities: {
      hasEngine: true,
      hasNativeEngine: true,
      hasFileSystem: false, // a document picker, not paths
      canInstallUpdate: false, // the app stores update the app
      canShare: true,
      canVibrate: true,
      canNotify: true,
    },
    storage: {
      // Preferences stores strings only, so values are JSON-encoded, as on the web.
      get: async (key) => {
        const { value } = await preferences.get({ key });
        return value === null ? undefined : (JSON.parse(value) as Json);
      },
      set: (key, value) => preferences.set({ key, value: JSON.stringify(value) }),
      delete: (key) => preferences.remove({ key }),
      keys: async () => (await preferences.keys()).keys.sort(),
    },
    engine: {
      available: true,
      connect: () =>
        connectBridgeEngine({
          listen: async (onLine, onExit) => {
            const lines = await engine.addListener("line", (e) => onLine(e.id, e.line));
            const exits = await engine.addListener("exit", (e) => onExit(e.id, e.error));
            return () => {
              void lines.remove();
              void exits.remove();
            };
          },
          start: async () => (await engine.start()).id,
          send: (id, line) => engine.send({ id, line }),
          stop: (id) => engine.stop({ id }),
        }),
    },
    files: {
      openText: ({ extensions }) => plugins.files.pickText({ extensions: [...extensions] }),
      saveText: async (file) => (await plugins.files.saveText(file)).saved,
    },
    notifier: {
      permission: async () => toPermission((await notifications.checkPermissions()).display),
      requestPermission: async () =>
        toPermission((await notifications.requestPermissions()).display),
      notify: async ({ title, body }) => {
        if ((await notifications.checkPermissions()).display !== "granted") return false;
        notificationId++;
        await notifications.schedule({
          notifications: [{ id: notificationId, title, body: body ?? "" }],
        });
        return true;
      },
    },
    share: {
      share: async (data) => {
        try {
          await plugins.share.share(data);
          return "shared";
        } catch {
          // Capacitor rejects with "Share canceled" on dismissal; it gives no error code to tell
          // a cancel from a failure, and a failed share leaves nothing to retry automatically.
          return "cancelled";
        }
      },
    },
    deepLinks: { subscribe: links.subscribe },
    haptics: { impact: (strength) => plugins.haptics.impact({ style: STYLE[strength] }) },
    updater: {
      check: async () => null,
      install: () =>
        Promise.reject(new PlatformError("unsupported", "The app stores update the app")),
    },
  };
}
