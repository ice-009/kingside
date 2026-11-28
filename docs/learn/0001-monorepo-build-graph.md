# 0001 · Monorepos, build graphs and caching

## The idea

A **monorepo** keeps many deployable things (web app, API, desktop and mobile shells, shared libraries) in one repository. The win is atomic change: one PR can change the chess rules library *and* every app that uses it, and CI proves they still fit together. The cost is that a naive CI rebuilds everything on every change, so a monorepo needs a **build graph** and a **cache**.

### Build graph (a DAG)

Every workspace declares what it depends on. That gives a directed acyclic graph:

```mermaid
graph LR
  web[apps/web] --> ui[packages/ui]
  web --> review[packages/review]
  web --> client[packages/api-client]
  review --> engine[packages/engine]
  review --> core[packages/chess-core]
  engine --> core
  api[apps/api] --> core
```

A task runner (Turborepo) walks this graph. `"dependsOn": ["^build"]` in `turbo.json` means "run `build` in my dependencies first". Tasks with no path between them (for example `api` and `ui`) run in parallel. This is the same topological-sort idea a database query planner or a job scheduler uses.

### Content-addressed caching

Turborepo hashes each task's inputs: the package's files, its dependencies' hashes, the task config and the tool versions. If that hash was seen before, it replays the stored output instead of running the task ("FULL TURBO"). This is **content addressing**, the same idea behind Git object IDs, Docker layers and CDN cache keys: *name things by a hash of what they are, and identical inputs never need recomputing.*

Because a dependency's hash is part of its dependents' hashes, a change to `chess-core` invalidates `engine`, `review` and `web`, but not `ui`. Invalidation follows the graph, so nothing is stale and nothing is rebuilt needlessly.

### Internal packages without a build step

Kingside's libraries export TypeScript source directly (`"exports": { ".": "./src/index.ts" }`). Whoever consumes them compiles them: Vite for the web app, Node 26's built-in type stripping for the API. Fewer build steps means less to cache and less to go wrong. The constraint is that code must use only *erasable* TypeScript (no `enum`, no `namespace`), which `erasableSyntaxOnly` enforces.

### One version per tool

`catalog:` in `pnpm-workspace.yaml` is a single source of truth for shared versions, much like a normalised database column instead of copies that drift apart.

## Where Kingside uses it

- `pnpm-workspace.yaml`: the workspace list, the version catalog, and a 14-day `minimumReleaseAge` supply-chain guard.
- `turbo.json`: the task graph and cache inputs and outputs.
- `packages/tsconfig/*.json`: one strict compiler baseline, plus presets per runtime.
- `scripts/check-workspaces.ts`: CI guard that the planned layout exists.

## Try it

```sh
pnpm typecheck            # first run: every task executes
pnpm typecheck            # second run: ">>> FULL TURBO", everything replayed from cache
echo '// x' >> packages/chess-core/src/index.ts
pnpm typecheck            # chess-core, engine, review, web and api miss; ui and api-client still hit
git checkout packages/chess-core/src/index.ts
pnpm turbo run typecheck --graph   # print the task graph
```

## Further reading

- Turborepo: [Caching](https://turborepo.com/docs/crafting-your-repository/caching) and [Internal packages](https://turborepo.com/docs/core-concepts/internal-packages)
- pnpm: [Workspaces](https://pnpm.io/workspaces) and [Catalogs](https://pnpm.io/catalogs)
- Google's "Why Google stores billions of lines of code in a single repository" (CACM, 2016)
