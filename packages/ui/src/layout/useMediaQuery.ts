import { useCallback, useSyncExternalStore } from "react";
import { type ShellLayout, shellQueries } from "./breakpoints.ts";

const hasMatchMedia = () =>
  typeof window !== "undefined" && typeof window.matchMedia === "function";

/**
 * Subscribes to a media query. `useSyncExternalStore` reads the current value
 * synchronously on the first render, so there is no frame at the wrong layout
 * (`useEffect` + `useState` would paint the phone layout first on a desktop).
 */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (!hasMatchMedia()) return () => {};
      const list = window.matchMedia(query);
      list.addEventListener("change", onChange);
      return () => list.removeEventListener("change", onChange);
    },
    [query],
  );
  const getSnapshot = useCallback(
    () => (hasMatchMedia() ? window.matchMedia(query).matches : false),
    [query],
  );
  return useSyncExternalStore(subscribe, getSnapshot, () => false);
}

/** Which navigation shape fits the viewport. Mobile first: no match means phone. */
export function useShellLayout(): ShellLayout {
  const rail = useMediaQuery(shellQueries.rail);
  const sidebar = useMediaQuery(shellQueries.sidebar);
  if (sidebar) return "sidebar";
  return rail ? "rail" : "tabbar";
}
