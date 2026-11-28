import { describe, expect, it } from "vitest";
import { packageName } from "./index.ts";

describe("@kingside/chess-core", () => {
  it("exports its own package name", () => {
    expect(packageName).toBe("@kingside/chess-core");
  });
});
