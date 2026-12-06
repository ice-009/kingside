/** Native capabilities behind one interface. See docs/learn/0030-ports-and-adapters.md. */
export { connectBridgeEngine, type EngineBridge } from "./bridge-transport.ts";
export {
  createDesktopPlatform,
  DESKTOP_COMMANDS,
  DESKTOP_EVENTS,
  type DesktopBridge,
} from "./desktop.ts";
export { createMobilePlatform, type MobilePlugins } from "./mobile.ts";
export type { Capabilities, Platform, PlatformKind } from "./platform.ts";
export {
  type DeepLinks,
  type EngineHost,
  type FileAccess,
  type Haptics,
  type ImpactStrength,
  type Json,
  type KeyValueStore,
  type Notifier,
  type Permission,
  PlatformError,
  type PlatformErrorCode,
  type Share,
  type ShareData,
  type ShareOutcome,
  type TextFile,
  type UpdateInfo,
  type Updater,
} from "./ports.ts";
export { PlatformProvider, usePlatform } from "./react.tsx";
export { browserEnv, createWebPlatform, type WebEnv } from "./web.ts";
