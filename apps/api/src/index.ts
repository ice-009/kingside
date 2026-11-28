import { packageName as chessCore } from "@kingside/chess-core";

/** Kingside API. The Fastify server replaces this placeholder in #79. */
export const packageName = "@kingside/api";

// Node 26 runs this file directly by stripping the type annotations, so the
// API needs no build step during development.
if (import.meta.main) {
  console.log(`${packageName} placeholder, using ${chessCore}`);
}
