import { z } from "zod";

/**
 * Twelve-factor config: everything that differs between environments comes from
 * environment variables, is parsed once at start-up, and is then passed around as
 * a typed, frozen object. Nothing else in the code reads `process.env`.
 */

// Env vars are always strings. These helpers turn them into real types and give
// each failure a readable message instead of "NaN" showing up in production.
const port = z.coerce.number().int().min(0).max(65535);
const boolean = z.enum(["true", "false"]).transform((value) => value === "true");
const csv = z.string().transform((value) =>
  value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean),
);

/** Origins the shipped clients run from: Vite dev server, Tauri and Capacitor webviews. */
const DEFAULT_CORS_ORIGINS = "http://localhost:5173,tauri://localhost,capacitor://localhost";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  // Loopback by default so a laptop never exposes the dev server to the network.
  // Containers set HOST=0.0.0.0 explicitly.
  HOST: z.string().min(1).default("127.0.0.1"),
  PORT: port.default(3000),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).optional(),
  CORS_ORIGINS: csv.prefault(DEFAULT_CORS_ORIGINS),
  // Set when a reverse proxy or CDN sits in front, so request.ip is the client's
  // address (from X-Forwarded-For) rather than the proxy's.
  TRUST_PROXY: boolean.prefault("false"),
  // After SIGTERM, how long in-flight requests get before we exit anyway. Keep it
  // below the orchestrator's kill grace period (Docker and Kubernetes default: 10-30 s).
  SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().min(100).max(120_000).default(10_000),
});

export type Env = z.infer<typeof envSchema>;

export interface Config extends Omit<Env, "LOG_LEVEL"> {
  readonly LOG_LEVEL: NonNullable<Env["LOG_LEVEL"]>;
}

/** Thrown when the environment is invalid; `main.ts` prints it and exits non-zero. */
export class ConfigError extends Error {
  readonly issues: readonly string[];

  constructor(issues: readonly string[]) {
    super(
      `Invalid environment configuration:\n${issues.map((issue) => `  - ${issue}`).join("\n")}`,
    );
    this.name = "ConfigError";
    this.issues = issues;
  }
}

/** Parse and validate `env` (defaults to `process.env`). Fails fast with every problem at once. */
export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    throw new ConfigError(
      result.error.issues.map((issue) => `${issue.path.join(".") || "(env)"}: ${issue.message}`),
    );
  }
  const parsed = result.data;
  return Object.freeze({
    ...parsed,
    // Quiet tests, chatty dev, normal prod, unless the operator says otherwise.
    LOG_LEVEL: parsed.LOG_LEVEL ?? (parsed.NODE_ENV === "test" ? "silent" : "info"),
  });
}
