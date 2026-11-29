import type { AbortSignalLike } from "../types.ts";

// The library tsconfig deliberately has no DOM or Node types; every runtime that runs these
// tests has these globals.
declare const AbortController: new () => { readonly signal: AbortSignalLike; abort(): void };
declare function setTimeout(callback: () => void, ms: number): unknown;

export function newAbortController(): { readonly signal: AbortSignalLike; abort(): void } {
  return new AbortController();
}

/** Resolves after a macrotask, so queued microtasks (transport replies) have all run. */
export function tick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}
