# Dependency licence policy

Kingside is [AGPL-3.0](../LICENSE) ([ADR 0003](adr/0003-license-agpl.md)), with an App Store additional permission for our own code ([ADR 0005](adr/0005-app-store-distribution.md)). Every dependency we install is code we may ship to users, so its licence must be compatible with ours. This page is the policy; the code that enforces it is below.

> This is engineering research, not legal advice. A lawyer must review it before any store submission (ADR 0005).

Our own workspace packages (`@kingside/*`) are `AGPL-3.0-only` and `private`. They are not third-party code, so the npm check does not list them.

## What enforces it

| Ecosystem | Tool | Policy lives in | Runs in |
| --- | --- | --- | --- |
| Rust crates | `cargo-deny` | [`deny.toml`](../deny.toml) | CI job `rust` |
| npm packages | [`scripts/check-licences.ts`](../scripts/check-licences.ts) over `pnpm licenses` | [`scripts/licence-policy.json`](../scripts/licence-policy.json) | CI job `workspace`, and weekly in [`licences.yml`](../.github/workflows/licences.yml) |

The two allowlists are kept in step on purpose. If you change one, change the other (or say in the PR why they differ).

Run it locally after `pnpm install`:

```sh
pnpm check:licences                                  # pass or fail, with counts
pnpm check:licences --report licence-report.json     # also write the full inventory
```

## How a package is judged

`pnpm licenses list -r --json` reports, for every installed package, the `license` string from its `package.json`. We treat that string as an [SPDX expression](https://spdx.github.io/spdx-spec/v2.3/SPDX-license-expressions/), which is boolean logic over licence ids:

- `MIT OR Apache-2.0`: the recipient chooses, so **one** allowed operand is enough.
- `MIT AND CC-BY-4.0`: both apply at once, so **every** operand must be allowed.
- `Apache-2.0 WITH LLVM-exception`: the base licence **and** the exception must be allowed.
- `AND` binds tighter than `OR`; parentheses work as usual; ids are case-insensitive; `GPL-3.0+` means `GPL-3.0-or-later`.

Anything that is not an SPDX expression (`SEE LICENSE IN LICENSE.txt`, `Custom: ...`, an empty string) cannot be checked by a machine and fails until a human reviews it and adds an exception. A package with no licence at all is reported by pnpm as `Unknown` and also fails: with no licence, no permission is granted.

The allowlist is **default deny**. The `banned` list in the policy file only improves the error message ("GPL-2.0-only: banned, because ..."); a licence we forgot to ban still fails because it is not allowed.

### Production versus dev dependencies

One allowlist applies to **both**. The report labels each package `prod` (reachable from a `dependencies` field of some workspace) or `dev`, so reviewers can see which is which, but the verdict does not change.

Why not relax dev dependencies: a dev tool is not conveyed to users, but (1) bundlers copy code from tooling into the shipped output, and manifests classify packages by intent, not by what ends up in the bundle; (2) a tool with a restrictive licence (SSPL, BUSL, a proprietary EULA) can bind us as its user and our CI, not only our users; (3) a looser dev policy needs a second list to maintain and an argument at every borderline package. If a genuinely dev-only tool needs a licence we would not ship, add it as a reviewed exception that says so.

## Allowed licence families

| Family | Ids | Why it is compatible with AGPL-3.0 |
| --- | --- | --- |
| Permissive | `MIT`, `MIT-0`, `Apache-2.0`, `BSD-2-Clause`, `BSD-3-Clause`, `ISC`, `Zlib`, `0BSD`, `BSL-1.0`, `Python-2.0`, `BlueOak-1.0.0` | Keep the notice and nothing else is asked. Apache-2.0 is compatible with GPL-3.0 and AGPL-3.0 (not with GPL-2.0, which does not matter to us). |
| Public domain | `CC0-1.0`, `Unlicense` | No conditions. |
| Data and Unicode | `Unicode-3.0`, `Unicode-DFS-2016`, `CC-BY-4.0` | Attribution only. `CC-BY-4.0` shows up on data (for example browser-support tables); we satisfy it through the notices file. Flagged for the lawyer review in ADR 0005. |
| Weak copyleft | `MPL-2.0`, `LGPL-2.1-or-later`, `LGPL-3.0-only`, `LGPL-3.0-or-later` | Obligations stay with the covered files or library. MPL-2.0 has an explicit secondary-licence clause for GPL/AGPL. The LGPL "or later" and v3 variants can be taken under GPL-3.0. |
| GPL family | `GPL-2.0-or-later`, `GPL-3.0-only`, `GPL-3.0-or-later`, `AGPL-3.0-only`, `AGPL-3.0-or-later` | Version 3 licences combine with AGPL-3.0 by design (GPLv3 section 13 and AGPLv3 section 13). `or-later` grants let us choose version 3. Example: `@lichess-org/chessground` is GPL-3.0-or-later. |
| Exceptions after `WITH` | `LLVM-exception`, `GCC-exception-3.1` | They only add permissions to an allowed base licence. |

## Banned, and why

| Licence | Why |
| --- | --- |
| `GPL-2.0-only` (and bare `GPL-2.0`), `LGPL-2.1-only` | No "or later" clause, so they cannot be upgraded to version 3. Version 2 and version 3 terms cannot be combined in one work. |
| `SSPL-1.0` | Source-available, not open source. Its service clause demands more than the AGPL does, which is a further restriction. |
| `BUSL-1.1`, `Elastic-2.0` | Restrict production or managed-service use until a change date (or forever). |
| `CC-BY-NC-*` | Non-commercial restrictions are further restrictions the AGPL forbids. |
| `CC-BY-SA-4.0` | ShareAlike only converts one way to GPL-3.0 and only for adaptations. Needs a human decision. |
| `UNLICENSED`, `Unknown`, missing | All rights reserved, or no declared licence. We have no permission to redistribute. |

Watch for commercial-only **assets** that look like packages: fonts, piece sets, sounds. Check their licence before adding them, even if the npm metadata says MIT (see [DATA_SOURCES](DATA_SOURCES.md)).

## Adding an exception

Prefer, in this order: (1) a different package; (2) asking the author to declare a clear SPDX licence; (3) an exception. To add one, edit `exceptions` in [`scripts/licence-policy.json`](../scripts/licence-policy.json):

```json
{
  "package": "example-package",
  "license": "SEE LICENSE IN LICENSE.md",
  "reason": "Read LICENSE.md on 2026-12-06: it is the MIT text. Upstream issue: <link>."
}
```

Rules:

- The entry matches by package **name and the exact `license` string reviewed**. If the package changes its licence, the exception stops applying and CI fails again, which is the point.
- `reason` is mandatory and must say what was read, by whom and when, and what the risk is. The policy loader rejects an empty reason.
- The PR that adds an exception explains it in its description and gets code-owner review like any change.
- Remove the entry when the package goes away. CI prints a warning for an exception that matches nothing.
- Never add an exception to unblock a banned licence (GPL-2.0-only, SSPL, non-commercial). Replace the package.

## The report and THIRD_PARTY_NOTICES

`pnpm check:licences --report licence-report.json` writes every installed package with its licence, versions, `prod`/`dev` scope and homepage, plus counts per licence. CI uploads it as the `licence-report` artifact on every run. It is deterministic (sorted, no timestamp). The AGPL compliance work (the `THIRD_PARTY_NOTICES` file shipped with each app) reads this inventory, so the list of what we ship and its licences has one source of truth.

The check looks at what `pnpm install` put on disk for the machine it runs on, so platform-specific optional packages (for example `@biomejs/cli-linux-x64` on CI, `-darwin-arm64` on a Mac) differ between machines. The CI report is the reference one.
