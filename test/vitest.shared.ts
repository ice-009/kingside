// Shared Vitest configuration factory. Every workspace's vitest.config.ts calls
// `defineWorkspaceConfig`, so test settings live in one place and a package only
// states what is different about it (name, DOM or not, coverage thresholds).
import { defineConfig } from "vitest/config";

interface Thresholds {
  lines: number;
  functions: number;
  branches: number;
  statements: number;
}

interface WorkspaceTestOptions {
  /** Project name shown in Vitest output, e.g. "@kingside/chess-core". */
  name: string;
  /** "node" for logic and servers, "happy-dom" for code that touches the DOM. */
  environment?: "node" | "happy-dom";
  /** Per-package coverage thresholds; defaults to 80% everywhere. */
  thresholds?: Partial<Thresholds>;
  /** Extra files left out of coverage, e.g. a process entry point with no logic of its own. */
  coverageExclude?: string[];
}

const DEFAULT_THRESHOLDS: Thresholds = {
  lines: 80,
  functions: 80,
  branches: 80,
  statements: 80,
};

export function defineWorkspaceConfig(options: WorkspaceTestOptions) {
  return defineConfig({
    test: {
      name: options.name,
      environment: options.environment ?? "node",
      include: ["src/**/*.test.{ts,tsx}"],
      coverage: {
        provider: "v8",
        // text for the terminal, html to browse, lcov for CI and editors.
        reporter: ["text", "html", "lcov"],
        reportsDirectory: "./coverage",
        include: ["src/**/*.{ts,tsx}"],
        exclude: ["src/**/*.test.{ts,tsx}", ...(options.coverageExclude ?? [])],
        thresholds: { ...DEFAULT_THRESHOLDS, ...options.thresholds },
      },
    },
  });
}
