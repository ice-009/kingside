import { describe, expect, it } from "vitest";
import { packageName } from "./index.ts";

describe("@kingside/engine", () => {
  it("exports its own package name", () => {
    expect(packageName).toBe("@kingside/engine");
  });
});
