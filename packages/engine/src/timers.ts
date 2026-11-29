// The library tsconfig has no DOM or Node types (this package must run in a worker, a Node
// sidecar host and a WebView alike). Timers exist in all of them, so declare the tiny surface used.
declare function setTimeout(callback: () => void, ms: number): unknown;
declare function clearTimeout(handle: unknown): void;

/** Rejects with `onTimeout()` after `ms`, unless `settle` runs first. Returns the cancel function. */
export function startTimer(ms: number, onTimeout: () => void): () => void {
  if (!Number.isFinite(ms)) return () => {};
  const handle = setTimeout(onTimeout, ms);
  return () => clearTimeout(handle);
}
