import type {
  DeepLinks,
  EngineHost,
  FileAccess,
  Haptics,
  KeyValueStore,
  Notifier,
  Share,
  Unsubscribe,
  Updater,
} from "./ports.ts";

export type PlatformKind = "web" | "desktop" | "mobile" | "memory";

/**
 * What this platform can do, known synchronously at startup so the UI can hide a button instead
 * of showing one that fails. The contract tests check that each flag matches the port's
 * behaviour, so a flag cannot lie.
 */
export interface Capabilities {
  /** Some engine is available (WASM worker or native). */
  readonly hasEngine: boolean;
  /** The engine is a native process or plugin (faster, multi-threaded, no download). */
  readonly hasNativeEngine: boolean;
  /** Real file paths and a save dialog, not browser downloads. */
  readonly hasFileSystem: boolean;
  readonly canInstallUpdate: boolean;
  readonly canShare: boolean;
  readonly canVibrate: boolean;
  readonly canNotify: boolean;
}

/** Everything the shared app may use from the device. Get it with `usePlatform()`. */
export interface Platform {
  readonly kind: PlatformKind;
  readonly capabilities: Capabilities;
  readonly storage: KeyValueStore;
  readonly engine: EngineHost;
  readonly files: FileAccess;
  readonly notifier: Notifier;
  readonly share: Share;
  readonly deepLinks: DeepLinks;
  readonly haptics: Haptics;
  readonly updater: Updater;
}

/** A set of handlers with an `emit`: the shared plumbing behind every `DeepLinks.subscribe`. */
export function createEmitter<T>(): {
  subscribe(handler: (value: T) => void): Unsubscribe;
  emit(value: T): void;
} {
  const handlers = new Set<(value: T) => void>();
  return {
    subscribe(handler) {
      handlers.add(handler);
      return () => {
        handlers.delete(handler);
      };
    },
    emit(value) {
      for (const handler of [...handlers]) handler(value);
    },
  };
}

/** A JSON round trip: the copy semantics every `KeyValueStore` promises. */
export const cloneJson = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
