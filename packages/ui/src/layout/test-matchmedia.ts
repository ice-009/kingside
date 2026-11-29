import { act } from "@testing-library/react";

/**
 * A fake `window.matchMedia` driven by a viewport width. It understands only the
 * `(min-width: Nem|Npx)` queries the shell uses, evaluates them against `setViewport`,
 * and fires `change` listeners like a real resize or an iPad rotation does.
 */
export function installMatchMedia(initialWidthPx: number) {
  let width = initialWidthPx;
  const lists = new Set<{ query: string; matches: boolean; listeners: Set<() => void> }>();

  const evaluate = (query: string) => {
    const m = /\(min-width:\s*([\d.]+)(em|px)\)/.exec(query);
    if (!m) return false;
    const px = m[2] === "em" ? Number(m[1]) * 16 : Number(m[1]);
    return width >= px;
  };

  window.matchMedia = ((query: string) => {
    const state = { query, matches: evaluate(query), listeners: new Set<() => void>() };
    lists.add(state);
    return {
      get matches() {
        return evaluate(query);
      },
      media: query,
      addEventListener: (_: string, fn: () => void) => state.listeners.add(fn),
      removeEventListener: (_: string, fn: () => void) => state.listeners.delete(fn),
    } as unknown as MediaQueryList;
  }) as typeof window.matchMedia;

  return {
    setViewport(next: number) {
      width = next;
      act(() => {
        for (const list of lists) for (const fn of list.listeners) fn();
      });
    },
  };
}
