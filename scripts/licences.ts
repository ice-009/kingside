// Dependency licence policy, as pure functions (no I/O, so every rule is unit-tested).
// `check-licences.ts` is the thin command-line wrapper that feeds these functions
// the output of `pnpm licenses` and exits non-zero when anything is not allowed.
//
// Why this exists: Kingside is AGPL-3.0 (ADR 0003). Every npm package we install
// is code we may convey to users, so its licence must be compatible with ours.
// The Rust side does the same job with `deny.toml`; this is the npm half, and the
// allowlist in `licence-policy.json` is kept in step with it.

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** One reviewed exception: this package, while it declares exactly this licence. */
export interface PolicyException {
  package: string;
  /** The raw `license` string we reviewed. If the package changes it, the exception stops applying. */
  license: string;
  reason: string;
}

export interface Policy {
  /** SPDX ids that are compatible with AGPL-3.0. Anything not listed is rejected. */
  allowed: string[];
  /** SPDX exceptions that may follow `WITH`, e.g. LLVM-exception. The base licence must be allowed too. */
  allowedExceptions: string[];
  /** Licences we name on purpose. Only used to give a better error message; the allowlist decides. */
  banned: Record<string, string>;
  exceptions: PolicyException[];
}

/** One entry of `pnpm licenses list --json`, which groups packages under their licence string. */
export interface PnpmPackage {
  name: string;
  versions: string[];
  license: string;
  homepage?: string;
}
export type PnpmLicences = Record<string, PnpmPackage[]>;

export type Scope = "prod" | "dev";

export interface PackageRecord {
  name: string;
  versions: string[];
  license: string;
  /** "prod" if any installed version is reachable from a `dependencies` field, else "dev". */
  scope: Scope;
  homepage?: string;
}

export interface Offender {
  record: PackageRecord;
  /** Human-readable reasons, one per disallowed licence id in the expression. */
  reasons: string[];
}

export interface CheckResult {
  records: PackageRecord[];
  offenders: Offender[];
  /** Records let through by an explicit exception, with the reason that was written down. */
  excepted: { record: PackageRecord; reason: string }[];
  /** Exceptions that matched no installed package. Probably stale; reported as a warning. */
  unusedExceptions: PolicyException[];
}

// ---------------------------------------------------------------------------
// SPDX expressions: a tiny parser
// ---------------------------------------------------------------------------
// An SPDX licence expression is boolean logic over licence ids:
//   expression := and-expr ("OR" and-expr)*
//   and-expr   := atom ("AND" atom)*          (AND binds tighter than OR)
//   atom       := "(" expression ")" | id ["+"] ["WITH" exception-id]
// "A OR B" means the recipient may pick either one; "A AND B" means the code is
// under both at once, so we must be able to satisfy both. That is why a policy
// check is a boolean evaluation, not a string lookup.

export type SpdxNode =
  | { kind: "id"; id: string }
  | { kind: "with"; id: string; exception: string }
  | { kind: "and" | "or"; operands: SpdxNode[] };

export class SpdxParseError extends Error {}

const TOKEN = /\s*(\(|\)|[A-Za-z0-9.+:_-]+)/y;

function tokenize(input: string): string[] {
  const tokens: string[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < input.length) {
    const start = TOKEN.lastIndex;
    const match = TOKEN.exec(input);
    if (match === null || match[1] === undefined) {
      // Trailing whitespace is fine; anything else is a character SPDX does not allow.
      if (input.slice(start).trim() === "") break;
      throw new SpdxParseError(`unexpected character at "${input.slice(start).trim()}"`);
    }
    tokens.push(match[1]);
  }
  return tokens;
}

/**
 * Deprecated `GPL-3.0+` style ids mean "or any later version". Newer SPDX data spells
 * that `GPL-3.0-or-later`, which is what the allowlist uses, so normalise to it.
 */
function normaliseId(id: string): string {
  if (id.endsWith("+") && /^(A|L)?GPL-/i.test(id)) return `${id.slice(0, -1)}-or-later`;
  return id;
}

/**
 * Parse an SPDX expression. Throws {@link SpdxParseError} for anything that is not one,
 * which is how free text such as `SEE LICENSE IN LICENSE.txt` is detected.
 */
export function parseSpdx(input: string): SpdxNode {
  const tokens = tokenize(input);
  if (tokens.length === 0) throw new SpdxParseError("empty licence expression");
  let pos = 0;
  const isOp = (t: string | undefined, op: string) => t?.toUpperCase() === op;

  function atom(): SpdxNode {
    const t = tokens[pos++];
    if (t === undefined) throw new SpdxParseError("expression ends unexpectedly");
    if (t === "(") {
      const inner = or();
      if (tokens[pos++] !== ")") throw new SpdxParseError("missing closing parenthesis");
      return inner;
    }
    if (t === ")" || isOp(t, "AND") || isOp(t, "OR") || isOp(t, "WITH")) {
      throw new SpdxParseError(`unexpected "${t}"`);
    }
    const id = normaliseId(t);
    if (isOp(tokens[pos], "WITH")) {
      pos++;
      const exception = tokens[pos++];
      if (exception === undefined || exception === "(" || exception === ")") {
        throw new SpdxParseError(`"WITH" must be followed by an exception id`);
      }
      return { kind: "with", id, exception };
    }
    return { kind: "id", id };
  }

  function chain(kind: "and" | "or", next: () => SpdxNode): SpdxNode {
    const operands = [next()];
    while (isOp(tokens[pos], kind.toUpperCase())) {
      pos++;
      operands.push(next());
    }
    return operands.length === 1 ? (operands[0] as SpdxNode) : { kind, operands };
  }
  const and = () => chain("and", atom);
  const or = (): SpdxNode => chain("or", and);

  const tree = or();
  if (pos < tokens.length) throw new SpdxParseError(`unexpected "${tokens[pos]}"`);
  return tree;
}

// ---------------------------------------------------------------------------
// Evaluating an expression against the policy
// ---------------------------------------------------------------------------

export interface Verdict {
  ok: boolean;
  /** When not ok: the licence ids (or `ID WITH EXC` terms) that made it fail. */
  bad: string[];
}

const lower = (s: string) => s.toLowerCase();

/**
 * Is this expression satisfiable using only licences the policy allows?
 *  - `OR`: the recipient picks, so one allowed operand is enough.
 *  - `AND`: all terms apply at once, so every operand must be allowed.
 *  - `X WITH E`: the base licence and the exception must both be allowed. An unknown
 *    exception is rejected because we have not reviewed what it changes.
 * SPDX ids are case-insensitive, so comparison is too.
 */
export function evaluate(
  node: SpdxNode,
  policy: Pick<Policy, "allowed" | "allowedExceptions">,
): Verdict {
  const allowed = new Set(policy.allowed.map(lower));
  const exceptions = new Set(policy.allowedExceptions.map(lower));
  const go = (n: SpdxNode): Verdict => {
    switch (n.kind) {
      case "id":
        return allowed.has(lower(n.id)) ? { ok: true, bad: [] } : { ok: false, bad: [n.id] };
      case "with":
        return allowed.has(lower(n.id)) && exceptions.has(lower(n.exception))
          ? { ok: true, bad: [] }
          : { ok: false, bad: [`${n.id} WITH ${n.exception}`] };
      case "or": {
        const verdicts = n.operands.map(go);
        return verdicts.some((v) => v.ok)
          ? { ok: true, bad: [] }
          : { ok: false, bad: verdicts.flatMap((v) => v.bad) };
      }
      case "and": {
        const failing = n.operands.map(go).filter((v) => !v.ok);
        return failing.length === 0
          ? { ok: true, bad: [] }
          : { ok: false, bad: failing.flatMap((v) => v.bad) };
      }
    }
  };
  return go(node);
}

/** Judge one raw `license` string from package metadata. */
export function judgeLicence(raw: string, policy: Policy): Verdict & { parseError?: string } {
  let tree: SpdxNode;
  try {
    tree = parseSpdx(raw);
  } catch (error) {
    if (error instanceof SpdxParseError) {
      return { ok: false, bad: [raw], parseError: error.message };
    }
    throw error;
  }
  return evaluate(tree, policy);
}

function explain(bad: string, parseError: string | undefined, policy: Policy): string {
  if (parseError !== undefined) {
    return `"${bad}" is not an SPDX expression (${parseError}); free text cannot be checked, so review it by hand and add an exception`;
  }
  const baseId = lower(bad.split(/\s+WITH\s+/i)[0] ?? bad);
  const bannedFor = Object.entries(policy.banned).find(([id]) => lower(id) === baseId);
  return bannedFor
    ? `${bad}: banned. ${bannedFor[1]}`
    : `${bad}: not on the allowlist (scripts/licence-policy.json)`;
}

// ---------------------------------------------------------------------------
// Whole-repo check
// ---------------------------------------------------------------------------

/**
 * Flatten pnpm's licence-keyed groups into one record per package, labelling each as
 * production or dev. `prod` is the same query run with `--prod`; a package is "prod"
 * when it appears there. (pnpm has no single query that reports both.)
 */
export function toRecords(all: PnpmLicences, prod: PnpmLicences): PackageRecord[] {
  const prodVersions = new Set<string>();
  for (const pkgs of Object.values(prod)) {
    for (const p of pkgs) for (const v of p.versions) prodVersions.add(`${p.name}@${v}`);
  }
  const records: PackageRecord[] = [];
  for (const [license, pkgs] of Object.entries(all)) {
    for (const p of pkgs) {
      const isProd = p.versions.some((v) => prodVersions.has(`${p.name}@${v}`));
      records.push({
        name: p.name,
        versions: [...p.versions].sort(),
        license,
        scope: isProd ? "prod" : "dev",
        ...(p.homepage === undefined ? {} : { homepage: p.homepage }),
      });
    }
  }
  return records.sort((a, b) => a.name.localeCompare(b.name));
}

/** Apply the policy to every record. Prod and dev packages are held to the same allowlist. */
export function checkRecords(records: PackageRecord[], policy: Policy): CheckResult {
  const used = new Set<PolicyException>();
  const offenders: Offender[] = [];
  const excepted: CheckResult["excepted"] = [];
  for (const record of records) {
    const verdict = judgeLicence(record.license, policy);
    if (verdict.ok) continue;
    const exception = policy.exceptions.find(
      (e) => e.package === record.name && e.license === record.license,
    );
    if (exception !== undefined) {
      used.add(exception);
      excepted.push({ record, reason: exception.reason });
      continue;
    }
    offenders.push({
      record,
      reasons: verdict.bad.map((b) => explain(b, verdict.parseError, policy)),
    });
  }
  return {
    records,
    offenders,
    excepted,
    unusedExceptions: policy.exceptions.filter((e) => !used.has(e)),
  };
}

/** Validate the shape of licence-policy.json; a typo in policy must not silently allow everything. */
export function parsePolicy(data: unknown): Policy {
  const fail = (msg: string): never => {
    throw new Error(`licence-policy.json: ${msg}`);
  };
  if (typeof data !== "object" || data === null) return fail("must be an object");
  const d = data as Record<string, unknown>;
  const strings = (key: string): string[] => {
    const v = d[key];
    if (!Array.isArray(v) || v.some((x) => typeof x !== "string"))
      fail(`"${key}" must be a string array`);
    return v as string[];
  };
  const banned = d["banned"];
  if (typeof banned !== "object" || banned === null) fail(`"banned" must be an object`);
  const exceptions = d["exceptions"];
  if (!Array.isArray(exceptions)) fail(`"exceptions" must be an array`);
  for (const e of exceptions as Record<string, unknown>[]) {
    for (const key of ["package", "license", "reason"]) {
      const value = e[key];
      if (typeof value !== "string" || value.trim() === "") {
        fail(`every exception needs a non-empty "${key}" (a reason is mandatory)`);
      }
    }
  }
  return {
    allowed: strings("allowed"),
    allowedExceptions: strings("allowedExceptions"),
    banned: banned as Record<string, string>,
    exceptions: exceptions as PolicyException[],
  };
}

// ---------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------

export interface Report {
  summary: {
    total: number;
    prod: number;
    dev: number;
    byLicence: Record<string, number>;
    excepted: number;
  };
  packages: (PackageRecord & { exception?: string })[];
}

/**
 * Machine-readable inventory of everything installed. Deterministic (sorted, no
 * timestamp) so two runs on the same lockfile produce identical files. This is the
 * input the future THIRD_PARTY_NOTICES generator reads.
 */
export function buildReport(result: CheckResult): Report {
  const byLicence: Record<string, number> = {};
  for (const r of result.records) byLicence[r.license] = (byLicence[r.license] ?? 0) + 1;
  const reasons = new Map(result.excepted.map((e) => [e.record, e.reason]));
  const prod = result.records.filter((r) => r.scope === "prod").length;
  return {
    summary: {
      total: result.records.length,
      prod,
      dev: result.records.length - prod,
      byLicence: Object.fromEntries(
        Object.entries(byLicence).sort(([a, x], [b, y]) => y - x || a.localeCompare(b)),
      ),
      excepted: result.excepted.length,
    },
    packages: result.records.map((r) => {
      const reason = reasons.get(r);
      return reason === undefined ? r : { ...r, exception: reason };
    }),
  };
}

// ---------------------------------------------------------------------------
// Dependency paths, from `pnpm why --json`
// ---------------------------------------------------------------------------

interface WhyNode {
  name: string;
  version: string;
  dependents?: WhyNode[];
  depField?: string;
  deduped?: boolean;
}

/**
 * Turn the reverse-dependency tree printed by `pnpm why --json` into readable chains
 * ("@kingside/api > fastify > ajv > fast-uri@3.1.9"), root first, shortest first.
 * A chain ends at a workspace package that lists the dependency in its manifest
 * (`depField`). Capped, because popular packages have thousands of paths.
 */
export function chainsFromWhy(why: unknown, limit = 3): string[] {
  const chains: string[][] = [];
  const walk = (node: WhyNode, trail: string[]) => {
    const here = [...trail, `${node.name}@${node.version}`];
    const parents = node.dependents ?? [];
    if (node.depField !== undefined || (parents.length === 0 && !node.deduped)) {
      chains.push(here);
      return;
    }
    for (const parent of parents) walk(parent, here);
  };
  if (Array.isArray(why)) for (const root of why as WhyNode[]) walk(root, []);
  return chains
    .sort((a, b) => a.length - b.length)
    .slice(0, limit)
    .map((c) => [...c].reverse().join(" > "));
}
