// The lint rule that keeps native SDKs out of shared code, tested against the real biome.json.
// Probe files are written to a temporary copy of the repo layout, not into the repo, so this
// test cannot race with the packages' own lint runs.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

// The repo root: the nearest folder up from where Vitest runs that has pnpm-workspace.yaml.
let repo = process.cwd();
while (!existsSync(join(repo, "pnpm-workspace.yaml"))) repo = dirname(repo);
const dir = mkdtempSync(join(tmpdir(), "kingside-boundary-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const NATIVE =
  'import { invoke } from "@tauri-apps/api/core";\nimport { App } from "@capacitor/app";\nexport { invoke, App };\n';
const CHESSGROUND =
  'import { Chessground } from "@lichess-org/chessground";\nexport { Chessground };\n';

/** Rule messages Biome reports per probe file. */
function lint(files: Record<string, string>): Record<string, string[]> {
  copyFileSync(join(repo, "biome.json"), join(dir, "biome.json"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  let out: string;
  try {
    out = execFileSync(
      join(repo, "node_modules/.bin/biome"),
      [
        "lint",
        "--vcs-enabled=false",
        "--only=style/noRestrictedImports",
        "--reporter=json",
        ...Object.keys(files),
      ],
      { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    );
  } catch (error) {
    out = (error as { stdout: string }).stdout; // exit 1 when there are errors
  }
  const report = JSON.parse(out) as {
    diagnostics: { message: string; location: { path: string } }[];
  };
  const byFile: Record<string, string[]> = Object.fromEntries(
    Object.keys(files).map((f) => [f, []]),
  );
  for (const d of report.diagnostics)
    byFile[d.location.path]?.push(d.message.startsWith("Native") ? "native" : "chessground");
  return byFile;
}

describe("import boundaries (biome.json)", () => {
  const result = lint({
    "apps/web/src/a.ts":
      NATIVE +
      CHESSGROUND.replace("Chessground }", "Chessground as C }").replace(
        "{ Chessground };",
        "{ C };",
      ),
    "packages/ui/src/a.ts": NATIVE,
    "packages/review/src/a.ts": NATIVE,
    "apps/desktop/src/main.ts": NATIVE,
    "apps/mobile/src/main.tsx": NATIVE,
    "apps/desktop/src/board.ts": CHESSGROUND,
    "packages/ui/src/board/ChessgroundAdapter.ts": CHESSGROUND,
    "packages/ui/src/board/ChessgroundAdapter2.ts": CHESSGROUND,
  });

  it("forbids Tauri and Capacitor imports in shared code", () => {
    expect(result["packages/ui/src/a.ts"]).toEqual(["native", "native"]);
    expect(result["packages/review/src/a.ts"]).toEqual(["native", "native"]);
  });

  it("allows them in the app shells", () => {
    expect(result["apps/desktop/src/main.ts"]).toEqual([]);
    expect(result["apps/mobile/src/main.tsx"]).toEqual([]);
  });

  it("keeps the chessground rule (ADR 0004) working alongside it everywhere", () => {
    // Biome overrides replace a rule's options instead of merging them; this catches a
    // config that silently drops one rule for files where both apply.
    expect(result["apps/web/src/a.ts"]?.sort()).toEqual(["chessground", "native", "native"]);
    expect(result["apps/desktop/src/board.ts"]).toEqual(["chessground"]);
    expect(result["packages/ui/src/board/ChessgroundAdapter.ts"]).toEqual([]);
    expect(result["packages/ui/src/board/ChessgroundAdapter2.ts"]).toEqual(["chessground"]);
  });
});
