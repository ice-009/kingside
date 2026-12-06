# Contributing to Kingside

Thanks for helping build Kingside. This guide covers the workflow from picking an issue to merging a pull request. By participating you agree to the [Code of Conduct](CODE_OF_CONDUCT.md).

## Workflow

1. **Pick an issue.** Browse the [issues](https://github.com/ice-009/kingside/issues), preferably within the current [milestone](https://github.com/ice-009/kingside/milestones). Issues labelled `good first issue` or `help wanted` are the best starting points. Comment on the issue to get it assigned before you start, so work is not duplicated.
2. **Branch** from `main` using `<type>/<issue#>-<slug>`, for example `feat/42-pgn-parser`. Types: `feat`, `fix`, `chore`, `docs`, `refactor`, `perf`, `test`, `ci`.
3. **Commit** using [Conventional Commits](https://www.conventionalcommits.org/), for example `feat(chess-core): parse PGN variations`.
4. **Open a pull request** against `main`. Fill in the template and link the issue with `Closes #N`.
5. **Get it merged.** CI must pass and a code owner must approve.

Kingside is also a learning project, so PR descriptions explain the system-design ideas behind a change, not just the change. The PR template has sections for this; fill them in.

## Pull requests

- The PR title must be a valid Conventional Commit. It becomes the squash commit message, and the `pr-title` check enforces it.
- Merging is squash-only. Keep the history linear and meaningful.
- Keep PRs small, under 400 changed lines where possible. Split large work into stacked or sequential PRs.
- The `ci` check must pass. On pull requests it runs only the packages your change affects (plus their dependents); coverage is attached to the run as the `coverage` artifact and summarised on the run page. See [CI/CD](README.md#cicd-and-branch-protection).
- At least one approving review from a code owner (see [CODEOWNERS](.github/CODEOWNERS)) is required. While the team is a single person, repository admins may merge their own PRs through the ruleset bypass.
- Add a [changeset](https://github.com/changesets/changesets) for any user-facing change (`pnpm changeset`, available from M0).
- Update documentation, and add or amend an [ADR](docs/adr/0001-record-architecture-decisions.md) when you change an architectural decision.

## Milestones and labels

Work is grouped into milestones `M0` to `M6`, described in the [roadmap](docs/ROADMAP.md). Each issue carries these labels:

| Group | Values |
| --- | --- |
| `type:` | epic, feature, task, bug, chore, docs, spike, security |
| `area:` | chess-core, ingest, position-index, search, opening-tree, players, review, engine, insights, repertoire, annotations, prep, accounts, api, web, desktop, mobile, ui, infra, ci, legal-data |
| `priority:` | p0 (urgent), p1, p2 |
| `size:` | S, M, L, XL |
| status | `status: blocked`, `status: needs-design` |
| community | `good first issue`, `help wanted` |

Epics track a theme and list their child issues as sub-issues.

## Local setup

Requirements: Node 26 (see `.nvmrc`) and pnpm 12 (`npm i -g pnpm@12.21.0`). Rust is installed with [rustup](https://rustup.rs) and `rust-toolchain.toml` pins the version. For the backing services (Postgres, Meilisearch, MinIO) install [Docker](https://docs.docker.com/get-docker/) with Compose v2.

```sh
pnpm install              # install every workspace (pnpm refuses releases younger than 14 days)
pnpm typecheck            # turbo run typecheck across all workspaces
pnpm lint                 # turbo run lint (Biome, from #37)
pnpm test                 # turbo run test (Vitest, from #40)
pnpm e2e                  # build the web app, then Playwright against `vite preview` (first: pnpm --filter @kingside/web exec playwright install chromium)
pnpm check:workspaces     # the planned layout still exists
pnpm --filter @kingside/api start   # run one workspace's script
```

Shared tool versions live in the `catalog:` section of `pnpm-workspace.yaml`; packages reference them as `"typescript": "catalog:"`. Every package's `tsconfig.json` extends a preset from `packages/tsconfig`.

### Backing services (Docker Compose)

`compose.yaml` starts Postgres 18, Meilisearch and MinIO (plus a one-shot job that creates the S3 bucket). Credentials are dev-only and public, and every port is bound to `127.0.0.1`.

```sh
cp .env.example .env      # optional: the same dev-only defaults are built into compose.yaml
pnpm dev:up               # start and wait until every service is healthy
pnpm dev:health           # prove each one works (extension, search health, bucket)
pnpm dev:down             # stop; data stays in named volumes
pnpm dev:reset            # stop, DELETE all local data, start fresh (re-runs init SQL)
```

| Service | URL on your machine | Dev credentials |
| --- | --- | --- |
| Postgres 18 | `postgres://kingside:kingside_dev_only@127.0.0.1:5432/kingside` (tests: database `kingside_test`) | see `.env.example` |
| Meilisearch | <http://127.0.0.1:7700> | master key in `.env.example` |
| MinIO S3 API | <http://127.0.0.1:9000>, bucket `kingside-dev` | `kingside_dev` / see `.env.example` |
| MinIO console | <http://127.0.0.1:9001> | same as above |

The position-index service is a placeholder, so it sits behind a profile: `docker compose --profile index run --rm position-index` builds the image and prints its version. `apps/api/.env.example` already lists matching `DATABASE_URL` and S3 variables. Images are pinned by version and digest; `pnpm check:compose` enforces that, and Dependabot proposes bumps.

### Rust

The Rust services (`services/position-index`, `services/ingest`) form a Cargo workspace at the repository root. Cargo and pnpm do not know about each other; run both sets of checks.

```sh
cargo fmt --check                                   # formatting
cargo clippy --workspace --all-targets -- -D warnings   # lints (warnings fail CI)
cargo test --workspace                              # unit tests
cargo deny check                                    # licences, advisories, bans (cargo install cargo-deny --locked)
```

Commit `Cargo.lock`. Add shared dependencies under `[workspace.dependencies]` and pin versions released at least 14 days ago.

## Data and licensing

Do not commit game databases or third-party data. Check [DATA_SOURCES](docs/DATA_SOURCES.md) before ingesting anything. All contributions are licensed under [AGPL-3.0](LICENSE) with the [Kingside App Store Exception](LICENSE-EXCEPTIONS) (see [ADR 0005](docs/adr/0005-app-store-distribution.md)). You keep your copyright. New dependencies must be compatible with the AGPL (see [ADR 0003](docs/adr/0003-license-agpl.md) and the [licence policy](docs/licences-policy.md); `pnpm check:licences` checks npm packages). Commit sign-off (DCO) will be required once #360 lands.

## Security

Do not report vulnerabilities in public issues. See [SECURITY.md](SECURITY.md).
