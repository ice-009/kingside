import { runPlatformContract } from "./testing/contract.ts";
import { createMemoryHarness } from "./testing/memory.ts";

runPlatformContract("memory, everything on", () => createMemoryHarness());
runPlatformContract("memory, everything off", () =>
  createMemoryHarness({
    capabilities: {
      hasEngine: false,
      hasNativeEngine: false,
      hasFileSystem: false,
      canInstallUpdate: false,
      canShare: false,
      canVibrate: false,
      canNotify: false,
    },
  }),
);
