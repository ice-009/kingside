# 0011 · CI as a distributed build system

## The idea

A CI run is a build executed on a **fresh machine with an empty disk**. Everything a laptop keeps for free (installed packages, compiled output, test results) must be fetched or recomputed every time. Make CI fast by treating it like a distributed build system: decide what *needs* to run, and reuse everything that has already been computed.

### Caching: keys and restore keys

A cache is a map from a **key** to a blob. The whole design problem is choosing the key.

- Too coarse (`turbo-cache`): every run overwrites the last, stale data is served, and you cannot tell what produced it.
- Too fine (`turbo-<sha>`): never a hit, because each commit has a new SHA.

GitHub's answer is two lookups. First an exact `key` match; failing that, the newest entry whose key starts with a `restore-keys` prefix. Kingside uses `key: turbo-linux-<commit sha>` (always unique, so it can be saved) with `restore-keys: turbo-linux-` (give me the newest one). That sounds wrong, since it may restore an out-of-date cache, but it is safe because **the cache holds content-addressed entries**: Turborepo names each entry by a hash of the task's inputs, so a stale entry is simply never looked up. The CI cache is a bag of artefacts; Turborepo is the thing that decides which are valid. Compare `Swatinem/rust-cache`, which does the same for Cargo with a key built from `Cargo.lock` and the toolchain.

Two scoping rules matter for safety:

- A run can restore caches from its own branch and from the base branch, never from a sibling PR. A PR therefore reads what `main` saved.
- If PR runs could *write* the cache, a fork PR could plant a poisoned build output that `main` later restores. So Kingside restores on every run but **saves only on `main`**. This is the same idea as read-only credentials for untrusted code.

### Local, actions and remote caches

| | What it is | Cost | Catch |
| --- | --- | --- | --- |
| Local (`.turbo/cache`) | A folder on the runner | Free | Dies with the VM unless persisted |
| Actions cache (used here) | Persist `.turbo/cache` between runs with `actions/cache` | Free, 10 GB per repo, evicted after 7 days unused | Whole folder is one blob, uploaded and downloaded even if one entry changed |
| Remote cache (Vercel, self-hosted) | An HTTP API; Turborepo fetches one entry per task | Needs a token | A secret that fork PRs do not receive, so forks run cold or need a read-only token; shares hits with developer laptops |

We start with the Actions cache because it needs no secret and no server. When the graph gets big enough that downloading one blob is slow, or when we want laptops to share hits, move to a remote cache. Nothing in `turbo.json` changes; only environment variables do.

### "Affected" builds: use the dependency graph

Caching skips work that was *done before*. Affected builds skip work that is *irrelevant*. `turbo run test --affected` diffs the branch against the merge base with the target branch, maps changed files to packages, then adds every package that **depends** on a changed one (the graph from [note 0001](0001-monorepo-build-graph.md), walked in reverse). A change in `chess-core` re-tests `engine`, `review` and `web`; a change in `ui` does not touch `chess-core`.

Two requirements follow. The diff needs the base commit, so the checkout must have history (`fetch-depth: 0`; a default shallow clone has one commit and the diff fails or runs everything). And "affected" is only as good as the graph: an input that is not declared (a root config, a shared fixture) will not trigger anything. That is why `turbo.json` lists `globalDependencies`. As a safety net, `main` and the merge queue always run the **full** pipeline, so a gap in the graph is caught within one merge instead of never.

### Required checks and the aggregate job

A branch ruleset names required checks by job name. If you require `lint`, `test` and `rust` and later rename or add a job, the ruleset must change and, worse, a job that is **skipped** (path filter, `--affected`) reports "skipped", which some configurations treat as passing and others as pending forever.

The fix is one stable aggregate job, `ci`, with `needs: [...]` and `if: always()`. It inspects the results of everything it needs and fails unless each is `success`. `always()` is essential: without it, a failed dependency *skips* `ci`, and a skipped required check can look like a pass. Adding a job to the pipeline is then a one-line change to `needs:`; the ruleset never changes. Kingside's `ci` is deliberately strict (skipped counts as failure) because every job always runs; a path-filtered job would have to allow `skipped` explicitly.

### Flaky-test hygiene

A test that fails 1% of the time, run 100 times a day, fails a run almost every day. Left alone, people re-run until green and stop trusting red. Habits that keep CI trustworthy:

- **Make randomness reproducible.** Tests use `seededRng` from `test/helpers.ts`, never `Math.random()` or the wall clock, so a failure repeats.
- **Never `sleep`; wait for a condition.** Fixed delays are the commonest source of timing flakes.
- **Isolate state.** No shared files, ports or database rows between tests.
- **Do not auto-retry in the required path.** Retries hide the flake. If a retry is ever added, report retried-then-passed tests so they are visible, and track each in an issue.
- **Quarantine, do not ignore.** A known-flaky test is tagged and moved out of the required check with an owner and a deadline.
- **Cache hits are not flakiness amplifiers, but they hide real nondeterminism.** A test replayed from cache is not re-run. A test whose result depends on something outside its declared inputs (the clock, the network) will be cached with whichever result it produced first. Keep tests hermetic so the cache is honest.

## Where Kingside uses it

- `.github/workflows/ci.yml`, `workspace` job: `fetch-depth: 0`; `actions/cache/restore` for `.turbo/cache`; `turbo run ... --affected` on pull requests and the full run elsewhere; `actions/cache/save` on `main` only; coverage table in the job summary; coverage uploaded as the `coverage` artifact.
- `rust` job: `rust-cache` with `save-if` main only.
- `ci` job: the aggregate gate named in the ruleset.
- All actions are pinned to commit SHAs; Dependabot keeps them current.

## Further reading

- GitHub Docs: [Dependency caching reference](https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching) (scope and restore-key matching rules)
- Turborepo: [Constructing CI](https://turborepo.com/docs/crafting-your-repository/constructing-ci) and [Remote Caching](https://turborepo.com/docs/core-concepts/remote-caching)
- Bazel: [Remote caching](https://bazel.build/remote/caching), the idea Turborepo borrows
- Google: "Software Engineering at Google", chapter 23, Continuous Integration, and chapter 11 on flaky tests
