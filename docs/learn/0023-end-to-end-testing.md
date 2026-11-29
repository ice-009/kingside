# 0023 · End-to-end testing: what only a real browser catches, and keeping it from flaking

## The idea

An end-to-end (e2e) test drives the real product the way a user does: it opens a real browser, loads a URL, clicks, and checks what is on screen. Everything between "the user did X" and "the user saw Y" is under test at once: the build, the server's response headers, the HTML, the CSS, the JavaScript bundle, the router and the browser itself.

### What e2e catches that unit tests cannot

Kingside's unit tests run in `happy-dom`, a JavaScript imitation of a browser. It is fast, and it is wrong in exactly the places that matter:

- **Layout and CSS.** happy-dom does no layout. It cannot tell whether the sidebar became a tab bar at 768px, or whether a button is covered by another element. A Playwright click fails if the element is hidden or overlapped, as a user's tap would.
- **Real media queries.** `matchMedia("(prefers-color-scheme: dark)")` is stubbed in unit tests. In e2e the browser really evaluates it, so we can prove the page is dark before any JavaScript runs.
- **Server behaviour.** Response headers (COOP and COEP, which make `crossOriginIsolated` true), the single-page-app fallback for deep links, and content types only exist when a real server answers.
- **The build.** Minification, chunk splitting, and a lazy route's chunk that fails to load only exist in the production bundle.
- **Integration.** Focus management in the "More" sheet, Back and Forward, resizing across a breakpoint: behaviours that emerge from many parts working together.

### The test pyramid, revisited

The classic pyramid says: many fast unit tests, fewer integration tests, very few e2e tests. The reasoning is cost. A unit test runs in milliseconds and points at one function; an e2e test takes seconds, needs a browser, and when it fails it only says "something in this whole stack is wrong". Kingside follows it: `chess-core` is hundreds of unit tests (no browser can find a move generation bug faster), while `apps/web/e2e` is about a dozen scenarios, each chosen because **only a browser can answer it**.

Two refinements. First, the pyramid is about *cost per bug found*, not purity: a cheap e2e test for "every route renders" catches a broken lazy import that no unit test would. Second, some teams prefer a "trophy" (more integration tests in the middle). The shared lesson is to test each thing at the lowest level that can see the bug, and to keep e2e for the seams between layers.

### Flakiness: why e2e tests fail randomly, and the cures

A flaky test passes and fails on the same code. Each one teaches the team to ignore red builds, which is worse than having no test.

| Cause | Example | Cure |
| --- | --- | --- |
| **Timing** | Click, then immediately read the URL, before the lazy route chunk has loaded | **Web-first assertions**: `await expect(page).toHaveURL(...)` retries until true or a timeout. Never `waitForTimeout(500)` (too short on a slow runner, wasted time on a fast one). |
| **Acting too early** | Clicking a button that React has not attached yet | **Auto-waiting**: Playwright's `click()` waits for the element to be attached, visible, stable, enabled and not covered before it acts. |
| **Shared state** | Test A leaves a `localStorage` value that changes test B | **Isolation**: every test gets a fresh browser context (cookies, storage, cache). Tests can then run in parallel and in any order. |
| **Animations** | Clicking a moving element; a screenshot taken mid-transition | Auto-waiting waits for the element to stop moving; screenshots can disable animations; Kingside's tokens zero durations under `prefers-reduced-motion`. |
| **Race in the test itself** | Two quick clicks, where the second interrupts the first navigation and the router *replaces* instead of *pushes* history (we hit this while writing the Back/Forward test) | Wait for each step's result before the next action. |
| **External dependencies** | A real third-party API being slow | Do not call it: serve fixtures, or use `page.route` to stub the network. |

**Retries with traces.** CI retries a failed test once, and records a **trace** (a time-travel recording: DOM snapshot, network, console and action log for every step) on that retry. If the retry passes, the test is reported as **flaky** rather than green, and the trace shows why. A retry is a diagnostic, not a fix: policy is to treat a flaky report as a bug to repair.

### Test against the production build, not the dev server

`vite dev` serves unbundled modules, compiles on the fly, injects hot-reload code and can send different headers. `vite build` plus `vite preview` serves the files users get: bundled, minified, hashed, split into chunks. Bugs that only exist in one of them (tree-shaking removing a side effect, a chunk path that 404s, a header set only in dev config) are invisible if you test the other. Kingside builds first, then runs Playwright against `vite preview`. The price is a build before the tests; Turborepo's cache makes that near-free when nothing changed.

### Accessibility smoke with axe

`@axe-core/playwright` injects axe-core into the page and reports WCAG violations it can detect automatically (missing names, bad ARIA, colour contrast, landmark structure). It finds only a minority of real problems, so it is a safety net against regressions, not a replacement for keyboard and screen-reader testing.

## How Kingside uses it

- `apps/web/playwright.config.ts`: `webServer` runs `vite preview` on the built app; projects are Chromium desktop and Chromium with Pixel 7 phone emulation (real Firefox and WebKit projects are added by `E2E_ALL_BROWSERS=1`, intended for a nightly run); retries and `trace: "on-first-retry"` only in CI.
- `apps/web/e2e/fixtures.ts`: an `auto` fixture fails any test that logs a console error or throws, so "no console errors" is checked on every page of every test.
- `apps/web/e2e/shell.ts`: a small page object (`Shell`) that finds the navigation by role and name, so tests survive markup changes. Locators are roles and text, never CSS classes.
- `theme.spec.ts` blocks all `.js` requests and then reads the computed background. What is painted is what the browser shows *before* React runs, which is the "no flash" guarantee.
- `.github/workflows/ci.yml`: the `e2e` job caches the browsers by Playwright version, builds and runs through `turbo run e2e` (with `--affected` on PRs), uploads the report and traces, and is in the `ci` aggregate's `needs:` (see note 0011).

## Try it

1. `pnpm e2e`, then `pnpm --filter @kingside/web exec playwright show-report`.
2. Break something on purpose: rename the "More" button label in `packages/ui`, run `pnpm e2e`, and read the failure and the video in `apps/web/test-results`.
3. Hunt for flakes the way CI would: `pnpm --filter @kingside/web exec playwright test --repeat-each=20`.
4. `E2E_ALL_BROWSERS=1 pnpm --filter @kingside/web exec playwright test` after `playwright install firefox webkit`.

## Further reading

- Playwright docs: Best Practices, Auto-waiting, Trace Viewer, and Test isolation.
- Martin Fowler: The Practical Test Pyramid; and "Eradicating Non-Determinism in Tests".
- Google Testing Blog: "Flaky Tests at Google and How We Mitigate Them".
