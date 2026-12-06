// Fails when an installed npm package has a licence that is not AGPL-3.0-compatible.
//
//   node scripts/check-licences.ts                       check the real install
//   node scripts/check-licences.ts --report out.json     also write the full inventory
//   node scripts/check-licences.ts --all a.json --prod b.json
//       check saved `pnpm licenses list --json` output instead (used by the tests)
//
// Policy: scripts/licence-policy.json, explained in docs/licences-policy.md.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import {
  buildReport,
  chainsFromWhy,
  checkRecords,
  type PnpmLicences,
  parsePolicy,
  toRecords,
} from "./licences.ts";

const { values } = parseArgs({
  options: {
    all: { type: "string" },
    prod: { type: "string" },
    report: { type: "string" },
    policy: { type: "string" },
  },
});

const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));
/** Run a pnpm command and parse its JSON output (the full tree can be several MB). */
const pnpmJson = (args: string[]): unknown =>
  JSON.parse(
    execFileSync("pnpm", args, {
      encoding: "utf8",
      maxBuffer: 256 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    }),
  );

try {
  const policy = parsePolicy(
    readJson(values.policy ?? new URL("licence-policy.json", import.meta.url).pathname),
  );

  // `-r` makes pnpm look at every workspace, not just the root manifest (which has no
  // production dependencies at all). Workspace packages themselves are private and
  // AGPL-3.0-only, and pnpm does not list them.
  const fromFiles = values.all !== undefined;
  const all = (
    fromFiles ? readJson(values.all as string) : pnpmJson(["licenses", "list", "-r", "--json"])
  ) as PnpmLicences;
  const prod = (
    values.prod !== undefined
      ? readJson(values.prod)
      : fromFiles
        ? {}
        : pnpmJson(["licenses", "list", "-r", "--json", "--prod"])
  ) as PnpmLicences;

  const result = checkRecords(toRecords(all, prod), policy);
  const report = buildReport(result);

  if (values.report !== undefined) {
    writeFileSync(values.report, `${JSON.stringify(report, null, 2)}\n`);
    console.log(`Wrote licence report to ${values.report}`);
  }

  console.log(
    `Checked ${report.summary.total} packages (${report.summary.prod} production, ${report.summary.dev} dev-only).`,
  );
  for (const [license, count] of Object.entries(report.summary.byLicence)) {
    console.log(`  ${String(count).padStart(4)}  ${license}`);
  }
  for (const { record, reason } of result.excepted) {
    console.log(`Exception: ${record.name} (${record.license}): ${reason}`);
  }
  for (const e of result.unusedExceptions) {
    console.warn(
      `::warning::Unused licence exception for ${e.package} (${e.license}); remove it if it is stale.`,
    );
  }

  if (result.offenders.length > 0) {
    console.error(
      `\nLicence check FAILED: ${result.offenders.length} package(s) are not allowed.\n`,
    );
    for (const { record, reasons } of result.offenders) {
      console.error(
        `  ${record.name}@${record.versions.join(", ")} [${record.scope}] declares "${record.license}"`,
      );
      for (const r of reasons) console.error(`    - ${r}`);
      // Only when scanning a real install: saved fixtures have no dependency tree.
      if (!fromFiles) {
        for (const v of record.versions) {
          try {
            // Registry versions are queryable; `file:` and `link:` specs are not, so fall back to the name.
            let why: unknown;
            try {
              why = pnpmJson(["why", "-r", "--json", `${record.name}@${v}`]);
            } catch {
              why = pnpmJson(["why", "-r", "--json", record.name]);
            }
            for (const chain of chainsFromWhy(why)) console.error(`    pulled in by: ${chain}`);
          } catch {
            console.error("    pulled in by: (pnpm why failed; run it by hand)");
          }
        }
      }
    }
    console.error(
      "\nSee docs/licences-policy.md for what to do (replace the package, or add a reviewed exception).",
    );
    process.exit(1);
  }
  console.log("Licence check OK.");
} catch (error) {
  console.error(
    `Licence check could not run: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exit(2);
}
