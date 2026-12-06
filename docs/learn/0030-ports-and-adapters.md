# 0030 · Ports and adapters: one app, three platforms

## The idea

Kingside's React app runs in a browser, inside Tauri on desktop and inside Capacitor on phones. Each has different ways to store a setting, open a file or start Stockfish. If screens call `@tauri-apps/api` or `navigator.share` directly, every screen fills up with `if (isDesktop)` branches, and the web bundle ships native SDK code it can never use.

**Ports and adapters** (also called hexagonal architecture, Alistair Cockburn, 2005) turns this around:

- A **port** is an interface that the application owns and names in its own terms: `KeyValueStore`, `EngineHost`, `FileAccess`. It says what the app needs, not how any platform does it.
- An **adapter** implements a port with one technology: localStorage, a Tauri command, a Capacitor plugin.
- The application depends only on ports. The choice of adapter happens once, at the edge (the *composition root*: `main.tsx` in each app).

That is the **dependency inversion principle**: the high-level code (review, board, routes) does not depend on the low-level code (Tauri); both depend on an abstraction the high-level side defines.

Three details make it work in practice:

1. **Contract tests.** An interface can only state types. A shared test suite, run against every adapter, states the behaviour: "a cancelled file dialog resolves `null`", "notify never prompts", "`capabilities.canShare` is true exactly when sharing can succeed". If the web and desktop adapters both pass, the app cannot tell them apart except through the flags.
2. **Humble objects.** Code that touches the real platform (`browserEnv()`, Tauri's `invoke`) is kept so thin that it barely needs testing. The decisions sit one layer up, in code that takes the platform as a parameter and can be tested with fakes.
3. **An enforced boundary.** A lint rule keeps `@tauri-apps/*` and `@capacitor/*` out of shared code, so the architecture survives a busy week. Kingside does the same for chessground (ADR 0004).

The cost is indirection. A port must be designed before the second platform exists, and a port that is too thin (one method per native call) or too generic adds work without hiding anything. That is why Kingside adds a port only when a feature needs it: the game store waits for #39 and the web engine for #82.

## How Kingside uses it

- `packages/platform/src/ports.ts`: the ports. Every method is async and takes serialisable values, because on desktop and mobile each call crosses an IPC bridge.
- `web.ts`, `desktop.ts`, `mobile.ts`: the adapters. Desktop and mobile take their bridge as a parameter (`DesktopBridge`, `MobilePlugins`), so this package imports no native SDK. `DESKTOP_COMMANDS` is the list of commands the Rust side of #125 must implement.
- `testing/contract.ts`: `runPlatformContract`, run against memory, web (two browser profiles), desktop and mobile with fakes of the native side.
- `react.tsx`: `PlatformProvider` and `usePlatform()`. `apps/web/src/main.tsx` is the composition root.
- `biome.json` plus `import-boundary.test.ts`: the boundary, tested against the real config.

## Try it

Add a `Clipboard` port with `writeText(text): Promise<boolean>`. Write the contract test first, then the memory and web adapters (`navigator.clipboard`). What should the desktop adapter call, and what should `capabilities` say on a browser without the Clipboard API?

## Further reading

- Alistair Cockburn, [Hexagonal architecture](https://alistair.cockburn.us/hexagonal-architecture/).
- Martin Fowler, [Humble Object](https://martinfowler.com/bliki/HumbleObject.html).
