# 0003 · Polyglot monorepos, Cargo workspaces and policy as code

## The idea

Kingside is written in two languages: TypeScript for the apps and the API, Rust for the position index. A **polyglot monorepo** keeps both in one repository so a change that spans the boundary (a new API field, a new query type) is one atomic pull request. The price is that you now run **two build systems side by side**, and neither understands the other.

### Why the position index is Rust

The position index answers "which games reached this position?" over tens of millions of games. That workload rewards things TypeScript cannot give:

- **Memory layout control.** Posting lists are compressed arrays of integers. In Rust you decide the exact bytes; in JavaScript every number is boxed or lives behind a typed array wrapper.
- **No garbage-collector pauses.** A GC pause is a latency spike on a service whose job is predictable p99 latency.
- **Native storage bindings.** RocksDB is C++; Rust binds to it with no runtime in between.
- **SIMD and tight loops.** Intersecting sorted lists of game IDs is exactly what vector instructions are for.

The apps stay in TypeScript because they share types and chess logic with each other (`packages/chess-core`), and because UI and glue code is where developer speed matters more than raw throughput. Use the language whose strengths match the workload.

### The boundary

Rust and TypeScript never import each other. They talk over a **network protocol** (HTTP or gRPC, designed in #110) with a schema both sides generate code from. That is a deliberate seam: each side can be built, tested, deployed and scaled independently, and the contract is the only coupling.

### Two workspaces, one repo

| | pnpm workspace | Cargo workspace |
| --- | --- | --- |
| Manifest | `pnpm-workspace.yaml` | root `Cargo.toml` `[workspace]` |
| Members | `apps/*`, `packages/*`, `services/*` that have a `package.json` | `services/position-index`, `services/ingest` |
| Shared versions | `catalog:` | `[workspace.dependencies]` |
| Shared config | `tsconfig` presets | `[workspace.package]`, `[workspace.lints]` |
| Lockfile | `pnpm-lock.yaml` | `Cargo.lock` |
| Task cache | Turborepo | `Swatinem/rust-cache` (and `target/`) |

The `services/*` glob appears in both. pnpm skips folders without a `package.json`, and Cargo only sees the members it lists, so each tool ignores the other's files. Neither needs the other installed to do its job.

**Lockfile discipline.** `Cargo.lock` is committed because we ship binaries, not a library. CI passes `--locked`, so a build that would change the lockfile fails instead of silently resolving newer versions. This is the same promise as `pnpm install --frozen-lockfile`: *the build is a pure function of the committed files.*

### Policy as code with cargo-deny

"Is this dependency allowed?" is usually answered in a wiki page or a reviewer's head. `deny.toml` turns it into a machine-checked rule that runs on every PR:

- **Licences**: an allowlist compatible with AGPL-3.0 (see ADR 0003). Anything else fails the build, including transitive dependencies nobody chose directly.
- **Advisories**: crates with a known vulnerability (RustSec database) or that were yanked fail.
- **Bans**: duplicate versions of one crate warn (binary bloat); wildcard version requirements are denied.
- **Sources**: only crates.io. A `git =` dependency cannot sneak in.

The analogy is a linter for your supply chain. Policies that live in code are versioned, reviewed in PRs, and enforced equally on everyone, including future you.

## Where Kingside uses it

- `Cargo.toml`: workspace members, shared package metadata, shared lints, tuned release profile (LTO, one codegen unit, abort on panic).
- `rust-toolchain.toml`: pinned compiler (1.100.0, at least 14 days old, mirroring the pnpm `minimumReleaseAge` rule).
- `deny.toml`: the policy.
- `.github/workflows/ci.yml`: the `rust` job, required through the aggregate `ci` job.

## Further reading

- [The Cargo Book: workspaces](https://doc.rust-lang.org/cargo/reference/workspaces.html)
- [cargo-deny book](https://embarkstudios.github.io/cargo-deny/)
- [lila-openingexplorer](https://github.com/lichess-org/lila-openingexplorer), a Rust + RocksDB service of the same shape
