import { describe, expect, it } from "vitest";
import { dependsOn, packageName } from "./index.ts";

describe("@kingside/engine", () => {
  it("exports its own package name", () => {
    expect(packageName).toBe("@kingside/engine");
  });
  it("resolves its workspace dependencies", () => {
    expect(dependsOn).toEqual(["@kingside/chess-core"]);
  });
});
