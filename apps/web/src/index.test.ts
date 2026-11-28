import { describe, expect, it } from "vitest";
import { dependsOn, packageName } from "./index.ts";

describe("@kingside/web", () => {
  it("exports its own package name", () => {
    expect(packageName).toBe("@kingside/web");
  });
  it("resolves its workspace dependencies", () => {
    expect(dependsOn).toEqual(["@kingside/api-client", "@kingside/review", "@kingside/ui"]);
  });
});
