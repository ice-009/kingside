# 0002 · Static analysis, formatting and fast feedback loops

## The idea

A change should be judged by the cheapest check that can catch its mistake. Kingside stacks four checks, ordered from cheap and broad to slow and narrow:

| Check | Tool | Answers | Typical cost |
| --- | --- | --- | --- |
| Format | Biome formatter | "Is this written the one agreed way?" | milliseconds |
| Lint | Biome linter | "Does this look like a known bug or bad habit?" | milliseconds |
| Typecheck | `tsc` | "Do the pieces fit together?" | seconds |
| Test | Vitest | "Does it do the right thing?" | seconds to minutes |

Each layer catches something the others cannot:

- **Lint** finds code that is *legal and type-correct but suspicious*: an unused import, a `var`, an `any` that switches the type system off, a missing `key` or an `<img>` without alt text.
- **Typecheck** finds *wrong shapes*: passing a string where a number is expected, forgetting a `null` case.
- **Tests** find *wrong behaviour*: code that compiles and looks fine but returns the wrong answer.

### Formatting is a solved problem

Style arguments (semicolons, quotes, line width) cost review time and teach nothing. A formatter removes the choice: the tool prints the code one way, so a diff only ever shows real changes. `.editorconfig` and `biome.json` agree on the basics (2 spaces, LF, final newline), and CI runs `biome check`, so style drift cannot merge.

Biome is one Rust binary that formats, lints and sorts imports. One tool means one config, one parse of each file and no ESLint-versus-Prettier rule conflicts.

### The test pyramid

```mermaid
graph TD
  e2e["End-to-end (few, slow): Playwright drives a real browser"]
  integration["Integration (some): several modules, a real database"]
  unit["Unit (many, fast): one function, no I/O"]
  e2e --> integration --> unit
```

Lower layers are faster, cheaper and pinpoint failures; upper layers prove the parts work together but are slow and flaky. You want many of the first and few of the last. Vitest covers the base (and some integration); Playwright arrives in #63.

### Fast feedback and per-package caching

The point of all of this is the loop between "I changed a line" and "I know if it is OK". If that loop takes minutes, people stop running it. So:

- Each package has its own `test` script, and Turborepo caches it by content hash (see [0001](0001-monorepo-build-graph.md)). Change `ui` and only `ui` and its dependents re-run tests; everything else replays from cache in milliseconds.
- The root `vitest.config.ts` lists every package as a *project*, so `pnpm vitest` gives one watch session across the repo for local work. CI uses the per-package path because only that path can be cached.
- Coverage is written to each package's `coverage/`, which `turbo.json` declares as a task output, so a cache hit restores the report too.

## How Kingside uses it

- `biome.json` is the single lint and format config; `pnpm check` runs it on the whole repo in CI, `pnpm lint:fix` and `pnpm format` fix locally.
- `test/vitest.shared.ts` is a config factory; each package's `vitest.config.ts` states only its name, environment and thresholds.
- `test/helpers.ts` holds the shared helpers: a seeded random number generator (so "random" tests are reproducible) and a fixture loader for `test/fixtures/`.

## Further reading

- [Biome: why Biome](https://biomejs.dev/internals/philosophy/)
- [Martin Fowler: The Practical Test Pyramid](https://martinfowler.com/articles/practical-test-pyramid.html)
- [Vitest: projects](https://vitest.dev/guide/projects)
- [Google Testing Blog: Test sizes](https://testing.googleblog.com/2010/12/test-sizes.html)
