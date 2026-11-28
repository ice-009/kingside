import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "./config.ts";

describe("loadConfig", () => {
  it("applies safe defaults for an empty environment", () => {
    const config = loadConfig({});
    expect(config).toMatchObject({
      NODE_ENV: "development",
      HOST: "127.0.0.1",
      PORT: 3000,
      LOG_LEVEL: "info",
      TRUST_PROXY: false,
      SHUTDOWN_TIMEOUT_MS: 10_000,
    });
    expect(config.CORS_ORIGINS).toEqual(
      expect.arrayContaining(["tauri://localhost", "capacitor://localhost"]),
    );
  });

  it("coerces strings from the environment into typed values", () => {
    const config = loadConfig({
      PORT: "8080",
      TRUST_PROXY: "true",
      CORS_ORIGINS: " https://a.example , https://b.example,",
      LOG_LEVEL: "debug",
    });
    expect(config.PORT).toBe(8080);
    expect(config.TRUST_PROXY).toBe(true);
    expect(config.CORS_ORIGINS).toEqual(["https://a.example", "https://b.example"]);
    expect(config.LOG_LEVEL).toBe("debug");
  });

  it("is silent by default under NODE_ENV=test", () => {
    expect(loadConfig({ NODE_ENV: "test" }).LOG_LEVEL).toBe("silent");
  });

  it("returns a frozen object", () => {
    expect(Object.isFrozen(loadConfig({}))).toBe(true);
  });

  it("reports every invalid variable at once", () => {
    const attempt = () =>
      loadConfig({ PORT: "not-a-number", NODE_ENV: "staging", TRUST_PROXY: "1" });
    expect(attempt).toThrow(ConfigError);
    try {
      attempt();
    } catch (error) {
      const { issues } = error as ConfigError;
      expect(issues).toHaveLength(3);
      expect(issues.join("\n")).toMatch(/PORT/);
      expect(issues.join("\n")).toMatch(/NODE_ENV/);
      expect(issues.join("\n")).toMatch(/TRUST_PROXY/);
    }
  });

  it("rejects an out-of-range port", () => {
    expect(() => loadConfig({ PORT: "70000" })).toThrow(/PORT/);
  });
});
