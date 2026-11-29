# 0021 · Wrapping an imperative library in a declarative framework

## The idea

React is declarative: you describe what the UI should look like for the current props, and React works out the DOM changes. Many excellent libraries (chessground, maps, charts, editors, video players) are **imperative**: you give them a DOM node, they build and mutate the DOM inside it, and you talk to them with method calls such as `set(config)` and `destroy()`. Putting one inside a React component means reconciling two models of who owns the DOM. Get it wrong and you get flicker, lost state, leaked listeners or an instance rebuilt on every render.

The recipe has five parts.

### 1. A foreign island: React never touches what the library owns

Render a plain `<div ref={host}>` with no children and no changing props. React will never try to reconcile its insides, and the library is free to fill it. Anything React *does* control (theme classes, size, `aria-label`) goes on a separate **outer** element. This is not cosmetic: chessground adds its own classes (`cg-wrap`, `orientation-black`) to the element you give it, and if React also set `className` on that element, the next render would overwrite them. Two elements, two owners.

### 2. Create once, in an effect with `[]` deps

The instance is expensive and stateful (DOM, listeners, drag state), so it must not be rebuilt when props change. Keep it in a `ref` (a box that survives renders and does not trigger one) and create it in `useLayoutEffect(() => { ...; return () => api.destroy() }, [])`. Layout effects run before the browser paints, so the board never appears empty for a frame. The cleanup function is the destructor: without `destroy()`, document-level listeners (chessground binds resize and mouse handlers on `document`) leak every time a board unmounts, which on a list page that mounts and unmounts hundreds of boards is a real leak.

React StrictMode (development) deliberately runs mount, cleanup, mount to flush out missing cleanups. A correct wrapper survives it: two creates, one destroy, one live instance. The test in `Board.test.tsx` asserts exactly that.

### 3. Props in, imperative calls out: diffing

The rest of the component is a translation of the latest props into the library's vocabulary. Kingside builds one plain object (`AdapterConfig`) with `useMemo`, then `useLayoutEffect(() => adapter.set(config), [config])`. Two details matter:

- **Stable inputs.** `lastMove` arrives as a fresh array on every parent render. Depending on the array would re-run the effect every time, so the memo depends on its two string elements instead. Equal values, no call.
- **The library often diffs for you.** `set()` in chessground compares against its own state and only writes DOM that changed. The wrapper's job is to avoid redundant calls cheaply, not to do a second diff.

Some libraries have settings that cannot be changed after creation. For chessground, whether coordinates exist is part of the wrapper DOM it builds once, so the adapter calls its `redrawAll()` when that flips. Read the library's source to find these; the docs rarely list them.

### 4. Stale closures: callbacks must always see the latest props

The adapter is created once, with callbacks such as `onMove`. A callback created in render 1 captures render 1's props forever: if the parent later passes a new `onMove` (because it closes over new state), the board would still call the old one. The fix is a ref that is overwritten on every render (`latest.current = { props, fen }`) and read **at call time** by a function that was itself created once. The same ref gives the *current* FEN when computing SAN for a move; using the FEN from creation time would produce wrong notation after the first move. `Board.test.tsx` captures the events object at creation, re-renders with a new FEN and callback, fires the old events object, and asserts the new callback ran.

### 5. The adapter boundary: why the library stays replaceable

`Board.tsx` imports no chessground. It imports `ChessgroundAdapter.ts`, which exposes three things in Kingside's own vocabulary: create from `(element, config, events)`, `set(config)`, `destroy()`. The config is plain data (strings, a `Map`), the events are plain callbacks, and no library type crosses the line. This is the **adapter pattern** (a ports-and-adapters boundary): the component depends on an interface we own, not on the concrete library.

ADR 0004's exit plan relies on it. If chessground stops being maintained, hits a WebView bug upstream will not fix, or a licence change, replacing it means writing a second file with the same surface and running the same contract tests against it. Piece sets and board themes are CSS classes, so they keep working if the new renderer emits the same class names. It also shapes testing: `Board.test.tsx` mocks the adapter and checks the React side (created once, set on change, destroyed on unmount), while `ChessgroundAdapter.test.ts` runs the real library in happy-dom and checks DOM structure. Each test suite fails for one reason only.

## How Kingside uses it

- `packages/ui/src/board/Board.tsx`: outer div with classes, inner `ks-board__surface` island, three effects as above.
- `packages/ui/src/board/ChessgroundAdapter.ts`: the only file that imports `@lichess-org/chessground`; maps the config, including the quirk that clearing `lastMove` needs the key present with `undefined`.
- `packages/ui/src/board/fenToBoardState.ts`: rules (turn, check, SAN) come from `chess-core`, so the UI never re-implements chess.
- `docs/adr/0004-board-renderer.md`: the decision and the exit plan this note explains.

## Try it

1. In `Board.tsx`, move the creation effect's dependency array from `[]` to `[config]` and run the tests. Which fail, and why would this also be visible as flicker in the browser?
2. Replace the `latest` ref with a direct `props.onMove` call inside the creation effect, then write a test where the parent passes a new `onMove`. Does it fail?
3. Open `/dev/board`, toggle Flip and Coordinates with the Elements panel open. Which nodes are replaced, and which stay?

## Further reading

- React docs: [Synchronizing with Effects](https://react.dev/learn/synchronizing-with-effects), [You might not need an effect](https://react.dev/learn/you-might-not-need-an-effect) and [Referencing values with refs](https://react.dev/learn/referencing-values-with-refs)
- React docs: [Separating events from effects](https://react.dev/learn/separating-events-from-effects) (the "latest value" pattern behind `useEffectEvent`)
- Alistair Cockburn: [Hexagonal architecture](https://alistair.cockburn.us/hexagonal-architecture/) (ports and adapters)
- Chessground source: [`api.ts`](https://github.com/lichess-org/chessground/blob/master/src/api.ts) and [`config.ts`](https://github.com/lichess-org/chessground/blob/master/src/config.ts)
