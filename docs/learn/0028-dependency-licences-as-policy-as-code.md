# 0028 · Dependency licences as a legal graph, enforced as code

## The idea

Your dependency tree is a **graph**, and each node carries a licence. For a project with a fixed licence of its own, "may I add this package?" is a graph question: is the licence on every node compatible with the licence at the root? A person checks one package once and forgets. A machine checks all of them, every time, including the ones four levels down that nobody chose.

### Licence expressions are boolean logic

Packages do not just say `MIT`. They say `(MIT OR Apache-2.0)` or `MIT AND CC-BY-4.0`, written in [SPDX](https://spdx.github.io/spdx-spec/v2.3/SPDX-license-expressions/). Read them as a formula over "licences I can accept":

- `A OR B`: the licensor offers a choice, so the formula is true if **any** operand is acceptable.
- `A AND B`: both apply at once, so it is true only if **all** operands are acceptable.
- `A WITH E`: licence A plus an exception that modifies it. Both must be acceptable.

`AND` binds tighter than `OR`, like multiplication over addition. A checker is a small parser plus an evaluator, about 100 lines. The trap is treating the string as text: `MIT OR GPL-2.0-only` is fine for us (pick MIT), `MIT AND GPL-2.0-only` is not.

### Default deny, and the fail-closed rule

There are two ways to write the list. A **blocklist** ("reject GPL-2.0-only") fails open: a licence you did not think of passes. An **allowlist** fails closed: anything unknown stops the build and a human decides. Free text such as `SEE LICENSE IN LICENSE.txt`, or a missing licence, cannot be evaluated, so it counts as "unknown" and fails. We still keep a small `banned` list, but only to write a better error message.

### Policy as code, with an exceptions process

A policy that lives in a wiki is read once. A policy that lives in the repo as data is versioned, reviewed in PRs and enforced on everyone equally. Real policies need exceptions, so design them in from the start: an exception names the package **and the exact licence string reviewed** (so a later relicensing re-triggers CI), must carry a written reason, and shows up as a diff a reviewer sees. Stale exceptions are reported so the list does not rot.

### Test the guard, not just the code

A checker that never fails is worse than none. The acceptance test is a fixture shaped like the real tool's output with a banned package in it, and an assertion that the command exits non-zero and names it. Table tests cover the boolean logic.

## Where Kingside uses it

- `scripts/licences.ts`: the SPDX parser, evaluator, exception matching and report builder (pure functions).
- `scripts/check-licences.ts`: runs `pnpm licenses`, prints offenders with the chain that pulls each in (`pnpm why`), writes the report.
- `scripts/licence-policy.json` and `docs/licences-policy.md`: the allowlist as data, and the reasoning in prose.
- `scripts/licences.test.ts` and `scripts/fixtures/`: table tests and the banned-licence fixture.
- `.github/workflows/ci.yml` (step in `workspace`) and `.github/workflows/licences.yml` (weekly).
- Compare `deny.toml` for the Rust half of the same policy ([note 0003](0003-polyglot-monorepos.md)), and [note 0005](0005-software-licensing-as-architecture.md) for why the constraint exists.

## Further reading

- [SPDX licence expressions](https://spdx.github.io/spdx-spec/v2.3/SPDX-license-expressions/)
- [GNU: licence compatibility and relicensing](https://www.gnu.org/licenses/gpl-faq.html#AllCompatibility)
- [OpenSSF Scorecard](https://github.com/ossf/scorecard) and [ClearlyDefined](https://clearlydefined.io/), for licence data at scale
