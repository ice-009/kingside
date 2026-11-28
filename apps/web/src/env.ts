import { z } from "zod";

const envSchema = z.object({
  /** Base URL of the Kingside API (apps/api). */
  VITE_API_BASE_URL: z.url().default("http://localhost:3000"),
  /** Which deployment this build is: drives feature flags and diagnostics later. */
  VITE_BUILD_CHANNEL: z.enum(["dev", "preview", "production"]).default("dev"),
});

export interface AppEnv {
  apiBaseUrl: string;
  buildChannel: "dev" | "preview" | "production";
}

/** Validate raw `import.meta.env`-style input once, failing loudly on bad config. */
export function parseEnv(raw: Record<string, unknown>): AppEnv {
  const parsed = envSchema.parse(raw);
  return { apiBaseUrl: parsed.VITE_API_BASE_URL, buildChannel: parsed.VITE_BUILD_CHANNEL };
}
