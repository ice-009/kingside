import { describe, expect, it } from "vitest";
import { packageName } from "./index.ts";

describe("@kingside/api-client", () => {
  it("exports its own package name", () => {
    expect(packageName).toBe("@kingside/api-client");
  });
});
