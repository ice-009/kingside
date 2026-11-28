// Cross-origin isolation headers (#36). Together they make `crossOriginIsolated`
// true, which unlocks SharedArrayBuffer and therefore multithreaded Stockfish WASM.
// Shared by the dev and preview servers; production hosts (Vercel, Caddy) get the
// same pair from their own config in #36.
export const crossOriginIsolationHeaders = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
} as const;
