# 0029 · Component-driven development: a story is a test fixture

## The idea

Most UI bugs live in a **state**, not a component: the board when the king is in check, the shell on a phone in dark mode, a list with zero rows. In a running app you reach a state by clicking through three screens and, for some, by arranging server data. **Component-driven development** (CDD) flips that: build and check each component in isolation, and give every interesting state a name you can open directly.

### A story is a named set of props

A **story** is a function from nothing to "this component with these inputs". For Kingside's `Board` that is a FEN, an orientation and a few flags. Three things follow from that one definition:

- **It is a fixture.** Test code and documentation both need "the board in check". Writing it once as a story means the docs page, the browser test and a future visual-regression screenshot all use the same input.
- **It is living documentation.** A page of prose goes stale the day someone renames a prop. A story is compiled with the component, so a stale one fails typecheck. Autodocs go further: the props table is read from the TypeScript types and TSDoc comments, so it is regenerated, not maintained.
- **It forces components to be pure-ish.** A component you cannot render without a router, a store and a network is hard to write a story for. The shell takes `renderLink` instead of importing a router, and the board takes `fen` instead of fetching a game, which is exactly what makes them storyable.

### Decorators and globals: cross-cutting concerns once

Every story needs the stylesheet and a theme. Repeating that in each story is the same mistake as copy-pasting setup into each test. Storybook has two hooks. A **decorator** wraps every story (ours sets `<html data-theme>`). A **global** is a value set from the toolbar or the URL that any decorator can read (`theme`, `viewport`). The theme switcher is therefore about ten lines: Kingside's themes are already pure CSS keyed on that attribute, so Storybook only has to flip it. Good architecture in the app makes the tooling cheap.

### The testing pyramid gets a middle layer

[Note 0023](0023-end-to-end-testing.md) covered the pyramid. Stories fill a gap between unit and end-to-end tests:

| Layer | Environment | Sees | Cost |
| --- | --- | --- | --- |
| Unit (`Board.test.tsx`) | happy-dom, no layout | logic, props to calls | milliseconds |
| **Story test** | real Chromium, one component | real CSS, focus, contrast, one interaction | about a second per file |
| End-to-end (`apps/web/e2e`) | real browser, whole app | integration, routing, headers | seconds each, flaky-prone |

A story test mounts a story in a real browser, runs its `play` function (a scripted interaction, such as opening the "More" sheet and pressing Escape) and then runs **axe**, the accessibility rule engine. Because the browser really computes styles, contrast in the dark theme is checked on real pixels, something happy-dom cannot do.

### Why a separate test configuration

Browser tests are slower and need an installed browser. Kingside keeps them out of `pnpm test` (fast, no browser, runs on every save) and runs them as their own Turborepo task, `test:stories`, in the CI job that already has Chromium. Same reasoning as the build graph in note 0001: put each check in the cheapest place that can see the bug.

## How Kingside uses it

- `packages/ui/.storybook/main.ts` lists where stories live and the three addons (docs, a11y, vitest); `preview.tsx` imports the same four stylesheets the app does, defines the **Theme** toolbar and the phone/tablet/desktop viewports taken from `breakpoints.ts`.
- Stories sit next to components: `Board.stories.tsx` (start, last move, check, flipped, read-only, playable, dark), `ResponsiveShell.stories.tsx` (each shell shape, plus a `play` test for the More sheet), `primitives.stories.tsx`.
- `src/tokens/Tokens.mdx` renders the token tables from the TypeScript sources that generate `tokens.css`, so the page cannot drift.
- `packages/ui/vitest.stories.config.ts` turns every story into a Vitest browser test with Playwright; `a11y: { test: "error" }` makes an axe violation fail it.
- `turbo.json` defines `test:stories`; the `e2e` job in CI runs it next to the Playwright tests.

## Try it

1. `pnpm storybook`, then switch Theme and Viewport in the toolbar while on **Layout / ResponsiveShell / Responsive**.
2. Add `<button type="button" />` as a new story and run `pnpm --filter @kingside/ui test:stories`. Read the axe failure.
3. Open **Foundations / Design tokens** in light and dark and compare it with `packages/ui/src/tokens/theme.ts`.

## Further reading

- Storybook docs: [Component Story Format and writing stories](https://storybook.js.org/docs/writing-stories) and [Vitest addon](https://storybook.js.org/docs/writing-tests/integrations/vitest-addon).
- Brad Frost, [Atomic Design](https://atomicdesign.bradfrost.com/), for building UIs as composable parts.
- Kent C. Dodds, [The Testing Trophy](https://kentcdodds.com/blog/the-testing-trophy-and-testing-classifications).
