import { FakeUciTransport } from "@kingside/engine/testing";
import { type Capabilities, cloneJson, createEmitter, type Platform } from "../platform.ts";
import {
  type ImpactStrength,
  type Json,
  type Permission,
  PlatformError,
  type ShareData,
  type TextFile,
  type Transport,
  type UpdateInfo,
} from "../ports.ts";
import { ALL_CAPABILITIES, type PlatformHarness } from "./harness.ts";

export interface MemoryPlatformOptions {
  /** Default: everything on. Turn flags off to render the UI as a weaker platform would. */
  readonly capabilities?: Partial<Capabilities>;
  /** Engine backend. Default: `FakeUciTransport`, a deterministic UCI engine from @kingside/engine. */
  readonly engine?: () => Transport;
}

/**
 * A complete platform in memory: for unit tests, Storybook and server rendering. Every port works
 * and every user decision is scripted through the returned harness.
 */
export function createMemoryHarness(options: MemoryPlatformOptions = {}): PlatformHarness {
  const capabilities: Capabilities = { ...ALL_CAPABILITIES, ...options.capabilities };
  const store = new Map<string, Json>();
  const picks: (TextFile | null)[] = [];
  const saveAnswers: boolean[] = [];
  const saved: TextFile[] = [];
  const permissionAnswers: Permission[] = [];
  let permission: Permission = "prompt";
  const shown: { title: string; body?: string }[] = [];
  const shareAnswers: ("shared" | "cancelled")[] = [];
  const shared: ShareData[] = [];
  const vibrations: ImpactStrength[] = [];
  const links = createEmitter<string>();
  let offered: UpdateInfo | null = null;
  let installs = 0;
  const unsupported = (what: string) =>
    new PlatformError("unsupported", `${what} is not available`);

  const platform: Platform = {
    kind: "memory",
    capabilities,
    storage: {
      get: async (key) => (store.has(key) ? cloneJson(store.get(key)) : undefined),
      set: async (key, value) => {
        store.set(key, cloneJson(value));
      },
      delete: async (key) => {
        store.delete(key);
      },
      keys: async () => [...store.keys()].sort(),
    },
    engine: {
      available: capabilities.hasEngine,
      connect: async () => {
        if (!capabilities.hasEngine) throw unsupported("An engine");
        return options.engine?.() ?? new FakeUciTransport();
      },
    },
    files: {
      openText: async () => picks.shift() ?? null,
      saveText: async ({ name, text }) => {
        if (!(saveAnswers.shift() ?? true)) return false;
        saved.push({ name, text });
        return true;
      },
    },
    notifier: {
      permission: async () => (capabilities.canNotify ? permission : "denied"),
      requestPermission: async () => {
        if (!capabilities.canNotify) return "denied";
        if (permission === "prompt") permission = permissionAnswers.shift() ?? "denied";
        return permission;
      },
      notify: async ({ title, body }) => {
        if (!capabilities.canNotify || permission !== "granted") return false;
        shown.push(body === undefined ? { title } : { title, body });
        return true;
      },
    },
    share: {
      share: async (data) => {
        if (!capabilities.canShare) return "unsupported";
        const answer = shareAnswers.shift() ?? "shared";
        if (answer === "shared") shared.push(data);
        return answer;
      },
    },
    deepLinks: { subscribe: links.subscribe },
    haptics: {
      impact: async (strength) => {
        if (capabilities.canVibrate) vibrations.push(strength);
      },
    },
    updater: {
      check: async () => (capabilities.canInstallUpdate ? offered : null),
      install: async () => {
        if (!capabilities.canInstallUpdate) throw unsupported("Self-update");
        if (offered === null) throw new PlatformError("failed", "No update to install");
        installs++;
      },
    },
  };

  return {
    platform,
    queuePick: (file) => picks.push(file),
    queueSaveAnswer: (confirm) => saveAnswers.push(confirm),
    saved: () => saved,
    queuePermissionAnswer: (answer) => permissionAnswers.push(answer),
    shown: () => shown,
    queueShareAnswer: (answer) => shareAnswers.push(answer),
    shared: () => shared,
    vibrations: () => vibrations,
    openLink: links.emit,
    ...(capabilities.canInstallUpdate
      ? { offerUpdate: (info: UpdateInfo) => (offered = info) }
      : {}),
    installs: () => installs,
  };
}

export const createMemoryPlatform = (options?: MemoryPlatformOptions): Platform =>
  createMemoryHarness(options).platform;
