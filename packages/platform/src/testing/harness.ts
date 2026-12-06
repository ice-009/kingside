import type { Capabilities, Platform } from "../platform.ts";
import type { ImpactStrength, Permission, ShareData, TextFile, UpdateInfo } from "../ports.ts";

/**
 * A platform plus a "remote control" for the user and the operating system, so one contract
 * suite can drive every adapter: the memory adapter implements it directly, and each real
 * adapter's test implements it with fakes of the native API underneath (a fake Tauri bridge, fake
 * Capacitor plugins, a stubbed browser).
 */
export interface PlatformHarness {
  readonly platform: Platform;
  /** What the user picks in the next open dialog; `null` means they cancel. */
  queuePick(file: TextFile | null): void;
  /** Whether the user confirms the next save dialog (default true). */
  queueSaveAnswer(confirm: boolean): void;
  saved(): readonly TextFile[];
  /** The user's answer to the next permission prompt. */
  queuePermissionAnswer(answer: Permission): void;
  shown(): readonly { title: string; body?: string }[];
  /** What the user does with the next share sheet. Only meaningful where `canShare`. */
  queueShareAnswer(answer: "shared" | "cancelled"): void;
  shared(): readonly ShareData[];
  vibrations(): readonly ImpactStrength[];
  /** The OS opens a link in the app. Absent where the platform has no deep links (the web). */
  openLink?(url: string): void;
  /** The update server offers a version. Absent where `canInstallUpdate` is false. */
  offerUpdate?(info: UpdateInfo): void;
  installs(): number;
}

export const ALL_CAPABILITIES: Capabilities = {
  hasEngine: true,
  hasNativeEngine: true,
  hasFileSystem: true,
  canInstallUpdate: true,
  canShare: true,
  canVibrate: true,
  canNotify: true,
};
