// The ports: what the shared React app may ask of the device it runs on. Each one is an
// interface with no platform in its name; adapters (web.ts, desktop.ts, mobile.ts, memory.ts)
// implement them. Rules for every port, so any adapter can sit behind it:
// - async (a native bridge is always a message round trip, even when the web version is not)
// - serialisable arguments and results (they may cross a Tauri IPC or Capacitor bridge)
// - "cannot here" is a capability flag the UI checks first, and `PlatformError("unsupported")`
//   if called anyway. It is never a silent success.
import type { Transport, Unsubscribe } from "@kingside/engine";

export type { Transport, Unsubscribe };

/** Values a port accepts and returns: what survives JSON and structured clone alike. */
export type Json =
  | null
  | boolean
  | number
  | string
  | readonly Json[]
  | { readonly [key: string]: Json };

export type PlatformErrorCode = "unsupported" | "failed";

export class PlatformError extends Error {
  readonly code: PlatformErrorCode;

  constructor(code: PlatformErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "PlatformError";
    this.code = code;
  }
}

/**
 * Small settings and UI state (theme, board preferences, last opened tab). Not for games: those
 * go to the game store of #39 (IndexedDB / SQLite), which needs queries and quotas this does not.
 * Values are stored as copies: mutating what `get` returned never changes the stored value.
 */
export interface KeyValueStore {
  get(key: string): Promise<Json | undefined>;
  set(key: string, value: Json): Promise<void>;
  delete(key: string): Promise<void>;
  /** All keys, sorted. */
  keys(): Promise<string[]>;
}

/**
 * Where a chess engine comes from on this platform. `connect` starts a fresh engine (Web Worker,
 * Tauri sidecar process, Capacitor native plugin) and returns its line transport; wrap it in
 * `UciEngine` from `@kingside/engine`. The review code then never knows which one it got.
 */
export interface EngineHost {
  readonly available: boolean;
  /** Rejects with `PlatformError("unsupported")` when `available` is false. */
  connect(): Promise<Transport>;
}

export interface TextFile {
  readonly name: string;
  readonly text: string;
}

export interface FileAccess {
  /** Asks the user for one file with one of `extensions` (e.g. `[".pgn"]`). Null when cancelled. */
  openText(options: { readonly extensions: readonly string[] }): Promise<TextFile | null>;
  /** Offers `file` to the user for saving. False when the user cancelled the save dialog. */
  saveText(file: TextFile & { readonly mimeType: string }): Promise<boolean>;
}

export type Permission = "granted" | "denied" | "prompt";

export interface Notifier {
  permission(): Promise<Permission>;
  /** Asks the user. Call it from a user gesture: browsers ignore requests made on page load. */
  requestPermission(): Promise<Permission>;
  /** Shows a notification when permission is granted. Never prompts; false when not shown. */
  notify(notification: { readonly title: string; readonly body?: string }): Promise<boolean>;
}

export interface ShareData {
  readonly title?: string;
  readonly text?: string;
  readonly url?: string;
}

export type ShareOutcome = "shared" | "cancelled" | "unsupported";

export interface Share {
  share(data: ShareData): Promise<ShareOutcome>;
}

/**
 * URLs the operating system hands to the app: `kingside://` links, and on desktop the path of a
 * `.pgn` file the user opened with Kingside. The web has no such channel, so nothing fires there.
 */
export interface DeepLinks {
  subscribe(handler: (url: string) => void): Unsubscribe;
}

export type ImpactStrength = "light" | "medium" | "heavy";

export interface Haptics {
  /** A short tap (a move was made). Does nothing where `canVibrate` is false. */
  impact(strength: ImpactStrength): Promise<void>;
}

export interface UpdateInfo {
  readonly version: string;
  readonly notes?: string;
}

/** App self-update (desktop, #177). The web updates through its service worker instead. */
export interface Updater {
  /** The available update, or null. Always null where `canInstallUpdate` is false. */
  check(): Promise<UpdateInfo | null>;
  /** Downloads and installs the update from the last `check`, then restarts the app. */
  install(): Promise<void>;
}
