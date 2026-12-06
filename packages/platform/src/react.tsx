import { createContext, type ReactNode, useContext } from "react";
import type { Platform } from "./platform.ts";

const PlatformContext = createContext<Platform | null>(null);

/**
 * Put once at the root of each app: apps/web passes `createWebPlatform()`, apps/desktop
 * `createDesktopPlatform(bridge)`, apps/mobile `createMobilePlatform(plugins)`, tests and stories
 * `createMemoryPlatform()`. Swapping this one prop is the only difference between the apps.
 */
export function PlatformProvider({
  platform,
  children,
}: {
  platform: Platform;
  children: ReactNode;
}) {
  return <PlatformContext.Provider value={platform}>{children}</PlatformContext.Provider>;
}

/** The current platform. Throws outside a `PlatformProvider`, so a missing provider fails loudly. */
export function usePlatform(): Platform {
  const platform = useContext(PlatformContext);
  if (platform === null) throw new Error("usePlatform() needs a <PlatformProvider> above it");
  return platform;
}
