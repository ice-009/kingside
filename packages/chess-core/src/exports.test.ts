import { describe, expect, it } from "vitest";
import pkg from "../package.json" with { type: "json" };
import { packageName, parseFen, STANDARD_START_FEN, toFen } from "./index.ts";

describe("package surface", () => {
  it("exports its own package name and a working FEN round trip from the root entry", () => {
    expect(packageName).toBe("@kingside/chess-core");
    const p = parseFen(STANDARD_START_FEN);
    expect(p.ok && toFen(p.value)).toBe(STANDARD_START_FEN);
  });

  // Smoke test: every subpath in the exports map must resolve and expose something.
  it.each(Object.entries(pkg.exports))("subpath %s is importable", async (subpath, target) => {
    const mod = await import(/* @vite-ignore */ target.replace("./src/", "./"));
    expect(Object.keys(mod).length, subpath).toBeGreaterThan(0);
  });
});
