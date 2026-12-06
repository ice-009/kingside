import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  buildReport,
  chainsFromWhy,
  checkRecords,
  evaluate,
  judgeLicence,
  type PackageRecord,
  type PnpmLicences,
  type Policy,
  parsePolicy,
  parseSpdx,
  SpdxParseError,
  toRecords,
} from "./licences.ts";

const policyFile = new URL("licence-policy.json", import.meta.url);
const realPolicy = parsePolicy(JSON.parse(readFileSync(policyFile, "utf8")));
const fixture = (name: string): PnpmLicences =>
  JSON.parse(readFileSync(new URL(`fixtures/${name}`, import.meta.url), "utf8"));

describe("SPDX expressions against the real policy (table)", () => {
  const cases: [expression: string, ok: boolean][] = [
    // single ids
    ["MIT", true],
    ["mit", true], // SPDX ids are case-insensitive
    ["Apache-2.0", true],
    ["MPL-2.0", true],
    ["GPL-3.0-or-later", true],
    ["GPL-3.0+", true], // deprecated spelling of -or-later
    ["GPL-2.0+", true], // -or-later can be taken under v3
    ["GPL-2.0-only", false],
    ["GPL-2.0", false],
    ["SSPL-1.0", false],
    ["BUSL-1.1", false],
    ["CC-BY-NC-4.0", false],
    ["UNLICENSED", false],
    ["Unknown", false],
    // OR: one allowed operand is enough
    ["(MIT OR Apache-2.0)", true],
    ["MIT OR GPL-2.0-only", true],
    ["GPL-2.0-only OR SSPL-1.0", false],
    ["(GPL-2.0-only OR MIT) AND ISC", true],
    // AND: every operand must be allowed
    ["MIT AND CC-BY-4.0", true],
    ["MIT AND CC-BY-NC-4.0", false],
    ["MIT AND (GPL-2.0-only OR SSPL-1.0)", false],
    ["MIT OR GPL-2.0-only AND SSPL-1.0", true], // AND binds tighter: MIT OR (GPL AND SSPL)
    // WITH: base and exception must both be allowed
    ["Apache-2.0 WITH LLVM-exception", true],
    ["GPL-3.0-or-later WITH GCC-exception-3.1", true],
    ["GPL-2.0-only WITH Classpath-exception-2.0", false],
    ["MIT WITH Some-Unreviewed-exception", false],
    // not SPDX at all
    ["SEE LICENSE IN LICENSE.txt", false],
    ["", false],
    ["MIT AND", false],
    ["(MIT", false],
    ["MIT)", false],
    ["MIT OR OR ISC", false],
    ["MIT WITH", false],
    ["Custom: https://example.com/licence", false],
  ];
  it.each(cases)("%j -> %s", (expression, ok) => {
    expect(judgeLicence(expression, realPolicy).ok).toBe(ok);
  });
});

describe("parseSpdx", () => {
  it("builds the tree with AND binding tighter than OR", () => {
    expect(parseSpdx("A OR B AND C")).toEqual({
      kind: "or",
      operands: [
        { kind: "id", id: "A" },
        {
          kind: "and",
          operands: [
            { kind: "id", id: "B" },
            { kind: "id", id: "C" },
          ],
        },
      ],
    });
  });

  it("accepts lower-case operators and extra whitespace", () => {
    expect(parseSpdx("  (a  or  b)  ")).toEqual({
      kind: "or",
      operands: [
        { kind: "id", id: "a" },
        { kind: "id", id: "b" },
      ],
    });
  });

  it("rejects characters SPDX does not allow", () => {
    expect(() => parseSpdx("MIT; DROP TABLE")).toThrow(SpdxParseError);
  });
});

describe("evaluate reports which ids failed", () => {
  const policy: Pick<Policy, "allowed" | "allowedExceptions"> = {
    allowed: ["MIT"],
    allowedExceptions: [],
  };
  it("lists every bad id of a failing OR / AND", () => {
    expect(evaluate(parseSpdx("GPL-2.0-only OR SSPL-1.0"), policy).bad).toEqual([
      "GPL-2.0-only",
      "SSPL-1.0",
    ]);
    expect(evaluate(parseSpdx("MIT AND SSPL-1.0"), policy).bad).toEqual(["SSPL-1.0"]);
  });
});

describe("checkRecords", () => {
  const base: Policy = {
    allowed: ["MIT"],
    allowedExceptions: [],
    banned: { "GPL-2.0-only": "no upgrade path" },
    exceptions: [],
  };
  const rec = (name: string, license: string): PackageRecord =>
    ({ name, versions: ["1.0.0"], license, scope: "prod" }) as const;

  it("explains banned and unlisted licences differently", () => {
    const result = checkRecords([rec("a", "GPL-2.0-only"), rec("b", "WTFPL")], base);
    expect(result.offenders.map((o) => o.reasons)).toEqual([
      ["GPL-2.0-only: banned. no upgrade path"],
      ["WTFPL: not on the allowlist (scripts/licence-policy.json)"],
    ]);
  });

  it("lets an exception through only for the exact licence that was reviewed", () => {
    const policy = {
      ...base,
      exceptions: [{ package: "a", license: "WTFPL", reason: "reviewed" }],
    };
    const ok = checkRecords([rec("a", "WTFPL")], policy);
    expect(ok.offenders).toEqual([]);
    expect(ok.excepted.map((e) => e.reason)).toEqual(["reviewed"]);
    // The package re-licensed itself: the old review no longer applies.
    expect(checkRecords([rec("a", "SSPL-1.0")], policy).offenders).toHaveLength(1);
    // Another package with the same licence is not covered.
    expect(checkRecords([rec("b", "WTFPL")], policy).offenders).toHaveLength(1);
  });

  it("reports exceptions that match nothing", () => {
    const stale = { package: "gone", license: "WTFPL", reason: "old" };
    expect(
      checkRecords([rec("a", "MIT")], { ...base, exceptions: [stale] }).unusedExceptions,
    ).toEqual([stale]);
  });
});

describe("toRecords and buildReport", () => {
  it("marks packages reachable with --prod as prod and counts licences", () => {
    const all: PnpmLicences = {
      MIT: [
        { name: "runtime", versions: ["1.0.0"], license: "MIT" },
        { name: "tool", versions: ["2.0.0"], license: "MIT" },
      ],
      ISC: [{ name: "both", versions: ["1.0.0", "2.0.0"], license: "ISC" }],
    };
    const prod: PnpmLicences = {
      MIT: [{ name: "runtime", versions: ["1.0.0"], license: "MIT" }],
      ISC: [{ name: "both", versions: ["2.0.0"], license: "ISC" }],
    };
    const report = buildReport(checkRecords(toRecords(all, prod), realPolicy));
    expect(report.summary).toEqual({
      total: 3,
      prod: 2,
      dev: 1,
      byLicence: { MIT: 2, ISC: 1 },
      excepted: 0,
    });
    expect(report.packages.map((p) => [p.name, p.scope])).toEqual([
      ["both", "prod"],
      ["runtime", "prod"],
      ["tool", "dev"],
    ]);
  });
});

describe("parsePolicy", () => {
  const valid = { allowed: ["MIT"], allowedExceptions: [], banned: {}, exceptions: [] };
  it("accepts a well-formed policy", () => {
    expect(parsePolicy(valid).allowed).toEqual(["MIT"]);
  });
  it("rejects an exception without a reason", () => {
    const bad = { ...valid, exceptions: [{ package: "x", license: "WTFPL", reason: " " }] };
    expect(() => parsePolicy(bad)).toThrow(/reason/);
  });
  it("rejects missing sections instead of allowing everything", () => {
    expect(() => parsePolicy({})).toThrow();
    expect(() => parsePolicy(null)).toThrow();
  });
  it("keeps the shipped policy free of banned ids in the allowlist", () => {
    const allowed = new Set(realPolicy.allowed.map((a) => a.toLowerCase()));
    for (const id of Object.keys(realPolicy.banned))
      expect(allowed.has(id.toLowerCase())).toBe(false);
  });
});

describe("chainsFromWhy", () => {
  const why = [
    {
      name: "bad",
      version: "1.0.0",
      dependents: [
        {
          name: "mid",
          version: "2.0.0",
          dependents: [{ name: "@kingside/api", version: "0.0.0", depField: "dependencies" }],
        },
        { name: "@kingside/web", version: "0.0.0", depField: "devDependencies" },
        { name: "seen-elsewhere", version: "1.0.0", deduped: true },
      ],
    },
  ];
  it("lists root-first chains, shortest first, skipping deduped stubs", () => {
    expect(chainsFromWhy(why)).toEqual([
      "@kingside/web@0.0.0 > bad@1.0.0",
      "@kingside/api@0.0.0 > mid@2.0.0 > bad@1.0.0",
    ]);
  });
  it("tolerates unexpected input", () => {
    expect(chainsFromWhy({})).toEqual([]);
  });
});

describe("fixture shaped like `pnpm licenses` output", () => {
  it("yields one offender per banned package and none for the dual-licensed one", () => {
    const banned = checkRecords(toRecords(fixture("licences-banned.json"), {}), realPolicy);
    expect(banned.offenders.map((o) => o.record.name)).toEqual([
      "banned-free-text",
      "banned-gpl2",
      "banned-no-licence",
      "banned-noncommercial",
    ]);
    const clean = checkRecords(toRecords(fixture("licences-clean.json"), {}), realPolicy);
    expect(clean.offenders).toEqual([]);
  });
});

describe("check-licences command (fixture install)", () => {
  const script = new URL("check-licences.ts", import.meta.url).pathname;
  const run = (...args: string[]) =>
    spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });
  const file = (name: string) => new URL(`fixtures/${name}`, import.meta.url).pathname;

  it("passes on a clean install, including a dual-licensed and a GPL-3 package", () => {
    const r = run("--all", file("licences-clean.json"));
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("Licence check OK.");
  });

  it("fails and names every offender when a banned licence is present", () => {
    const r = run(
      "--all",
      file("licences-banned.json"),
      "--prod",
      file("licences-banned-prod.json"),
    );
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('banned-gpl2@3.0.0 [prod] declares "GPL-2.0-only"');
    expect(r.stderr).toContain("banned-noncommercial");
    expect(r.stderr).toContain("CC-BY-NC-4.0: banned");
    expect(r.stderr).toContain("banned-free-text");
    expect(r.stderr).toContain("banned-no-licence");
    expect(r.stderr).not.toContain("fine-package");
  });

  it("exits 2 (not 0 or 1) when the policy file is broken", () => {
    const r = run("--all", file("licences-clean.json"), "--policy", file("licences-clean.json"));
    expect(r.status).toBe(2);
  });
});
