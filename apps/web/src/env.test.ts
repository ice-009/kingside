import { describe, expect, it } from "vitest";
import { parseEnv } from "./env.ts";

describe("parseEnv", () => {
  it("applies defaults", () => {
    expect(parseEnv({})).toEqual({
      apiBaseUrl: "http://localhost:3000",
      buildChannel: "dev",
    });
  });
  it("accepts valid overrides", () => {
    expect(
      parseEnv({ VITE_API_BASE_URL: "https://api.kingside.app", VITE_BUILD_CHANNEL: "production" }),
    ).toEqual({ apiBaseUrl: "https://api.kingside.app", buildChannel: "production" });
  });
  it("rejects a malformed URL or unknown channel", () => {
    expect(() => parseEnv({ VITE_API_BASE_URL: "not a url" })).toThrow();
    expect(() => parseEnv({ VITE_BUILD_CHANNEL: "staging" })).toThrow();
  });
});
