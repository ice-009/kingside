import { describe, expect, it } from "vitest";
import { dependsOn, packageName } from "./index.ts";

describe("@kingside/review", () => {
  it("exports its own package name", () => {
    expect(packageName).toBe("@kingside/review");
  });
  it("resolves its workspace dependencies", () => {
    expect(dependsOn).toEqual(["@kingside/chess-core", "@kingside/engine"]);
  });
});
