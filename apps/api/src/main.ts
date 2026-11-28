import process from "node:process";
import { ConfigError, loadConfig } from "./config.ts";
import { buildServer } from "./server.ts";
import { createShutdown } from "./shutdown.ts";

// The only file that touches process-level things: env, signals, sockets, exit codes.
// Node runs it directly from TypeScript (no build step), see ADR 0007 and #336.

let config: ReturnType<typeof loadConfig>;
try {
  config = loadConfig();
} catch (error) {
  // Fail fast and loudly: a service with a bad config should never start serving.
  console.error(error instanceof ConfigError ? error.message : error);
  process.exit(1);
}

const app = buildServer(config);
const shutdown = createShutdown(app, {
  timeoutMs: config.SHUTDOWN_TIMEOUT_MS,
  exit: (code) => process.exit(code),
});

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => void shutdown(signal));
}

try {
  await app.listen({ host: config.HOST, port: config.PORT });
} catch (error) {
  app.log.fatal({ err: error }, "failed to start");
  process.exit(1);
}
