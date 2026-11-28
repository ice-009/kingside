import { describe, expect, it } from "vitest";
import { packageName } from "./index.ts";

describe("@kingside/ui", () => {
  it("exports its own package name", () => {
    expect(packageName).toBe("@kingside/ui");
  });
});
