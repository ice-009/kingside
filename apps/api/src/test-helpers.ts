import { type Config, loadConfig } from "./config.ts";

/** A valid test config; override single fields per test. Logging is silent under NODE_ENV=test. */
export function testConfig(env: Record<string, string> = {}): Config {
  return loadConfig({ NODE_ENV: "test", ...env });
}
