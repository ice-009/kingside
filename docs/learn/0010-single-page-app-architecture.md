# 0010 · Single-page apps: routing, code splitting and cross-origin isolation

## The idea

A single-page app (SPA) loads one HTML document, then JavaScript decides what to show for each URL without asking the server for a new page. That makes navigation instant after the first load, but it moves work from the server to the user's device, and the first load is where phones feel it.

### Client-side routing

A router maps a URL to a tree of components. When you click a link, the router calls `history.pushState` to change the address bar without a page load, matches the new path against its route table, and renders the matching components. The back button works because the router listens for `popstate`.

Two consequences:

- **The server must serve the same `index.html` for every path.** If someone opens `/games/42` directly, the server has no file called that. It must fall back to `index.html` and let the router take over. (`vite preview` does this; Vercel needs a rewrite rule; a CDN needs a "single-page" setting.)
- **A data router** (React Router's `createBrowserRouter`) owns navigation state outside React: it can run a route's `loader` before rendering, track pending navigations, and catch thrown errors per route and show that route's error boundary, instead of every page re-inventing `useEffect` + loading flags.

### Code splitting per route

A bundler normally concatenates everything reachable from `main.tsx` into one JavaScript file. The browser cannot show anything until it has downloaded, parsed and run all of it. `import("./routes/review.tsx")` is a **dynamic import**: the bundler emits that module as a separate chunk and fetches it only when the code runs. With React Router's `lazy`, that moment is "the URL matched this route".

Why it matters on phones:

- Download time scales with bytes. On a slow 4G link (about 1.6 Mbit/s), 350 kB is roughly 1.7 s; 100 kB is about 0.5 s.
- **Parse and execute time is the hidden cost.** A mid-range Android CPU can be 4 to 6 times slower than a laptop, and JavaScript, unlike an image, has to be compiled and run before it is useful. Bytes of JS cost more than bytes of image.
- Most visitors use one or two routes per session. Shipping the chess database search, the review report and the opening explorer to someone who opened one game is wasted download.

The trade-off is a **waterfall**: the shell loads, then the route chunk is requested, then it renders. Mitigations are `<link rel="modulepreload">` for likely next routes, prefetching on link hover or focus, and keeping route chunks small.

### The critical rendering path

Between "user taps a link" and "pixels appear", the browser must: fetch HTML, discover and fetch **render-blocking** resources (CSS in `<head>`, synchronous scripts), build the DOM and CSSOM, compute layout, paint and composite. Module scripts (`<script type="module">`) do not block parsing, but a client-rendered SPA still shows a blank page until the JS has run, because the HTML contains only `<div id="root">`. That is why **initial JS size** is the number to watch, and why the metrics are Largest Contentful Paint (when the main content appeared) and Interaction to Next Paint (how quickly it responds).

### Cross-origin isolation, SharedArrayBuffer and WASM threads

Multithreaded Stockfish WASM runs engine threads as Web Workers that share one block of memory, a `SharedArrayBuffer` (SAB). Shared memory means one thread can observe another's writes with nanosecond timing, and that is exactly what the Spectre CPU side-channel attacks need to read memory they should not. After Spectre (2018) browsers disabled SAB, and re-enabled it only for pages that are **cross-origin isolated**: pages that have proven that nothing from another origin shares their process.

Two response headers on the HTML document create that guarantee:

- `Cross-Origin-Opener-Policy: same-origin` (COOP) puts the page in its own browsing-context group, so a window opened from another origin cannot hold a reference to it. Side effect: OAuth popups that talk back via `window.opener` stop working, so Kingside uses redirect flows.
- `Cross-Origin-Embedder-Policy: require-corp` (COEP) says every subresource (images, scripts, workers, fonts) must either be same-origin or explicitly opt in with `Cross-Origin-Resource-Policy` or CORS. The page therefore cannot pull another site's data into its process by accident.

When both are present, `self.crossOriginIsolated === true` and `new SharedArrayBuffer(n)` works. If either is missing, the engine must fall back to a single-threaded WASM build. `COEP: credentialless` is a looser variant that lets cross-origin images load without opt-in (Chromium and Firefox only), at the cost of sending no cookies for them.

## Where Kingside uses it

- `apps/web/src/router.tsx`: one `routes` array; every page is `lazy: () => import(...)`. `apps/web/src/shell/AppShell.tsx` is the layout route, with `<Suspense>` around the `<Outlet />` and `RouteError` as the route-level error boundary, so a failing page keeps the nav alive.
- Build evidence (PR #22): the entry chunk holds React, React Router and the shell; each page is a separate sub-kilobyte chunk fetched on navigation. As real pages grow (database search, review), they stay out of the first load.
- `apps/web/headers.ts` sets COOP and COEP on the Vite dev and preview servers so threaded WASM can be developed locally. Production headers (Vercel, the Caddy proxy, Tauri and Capacitor custom schemes) come with #36.
- `apps/web/src/env.ts` validates build-time config with zod at startup, so a bad API URL fails on load, not on the first request.

## Try it

1. `pnpm --filter @kingside/web build`, then compare `dist/assets/index-*.js` with the route chunks. Add a heavy import (for example a large library) to one route and rebuild: it should grow only that route's chunk.
2. `pnpm --filter @kingside/web preview`, open DevTools > Network, click between nav links, and watch a tiny chunk load on first visit and not at all on the second.
3. In the preview tab's console run `crossOriginIsolated` (true) and `new SharedArrayBuffer(8)`. Then remove the headers from `vite.config.ts`, restart, and run both again.
4. In DevTools, set Network to "Slow 4G" and CPU to 4x slowdown, hard-reload, and look at the Performance panel: how much time is script evaluation vs download?

## Further reading

- web.dev: [Making your website "cross-origin isolated" using COOP and COEP](https://web.dev/articles/coop-coep) and [Why you need "cross-origin isolated" for powerful features](https://web.dev/articles/why-coop-coep)
- web.dev: [Code splitting with dynamic imports](https://web.dev/articles/reduce-javascript-payloads-with-code-splitting) and [Critical rendering path](https://web.dev/learn/performance/understanding-the-critical-path)
- React Router docs: [Route `lazy`](https://reactrouter.com/start/data/route-object#lazy) and [Error boundaries](https://reactrouter.com/how-to/error-boundary)
- MDN: [SharedArrayBuffer](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/SharedArrayBuffer#security_requirements) and [History API](https://developer.mozilla.org/en-US/docs/Web/API/History_API)
