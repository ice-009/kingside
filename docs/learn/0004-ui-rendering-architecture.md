# 0004 · Rendering architecture for interactive UIs

## The idea

Every interactive UI is a loop: **input, state change, render, present**. The 16 ms question is how much work a state change causes between the input and the pixels. The renderer you choose decides that.

### The browser pipeline

For every frame the browser may do: **JavaScript, style, layout, paint, composite**.

- **Layout** works out the geometry of every affected box. It is the most expensive step and can cascade: changing one width can move siblings and parents.
- **Paint** turns boxes into pixels (text, colours, borders, images) into layers.
- **Composite** stacks layers on the GPU. Moving, scaling, rotating or fading a layer is only compositing work.

`transform` and `opacity` can be changed without layout or paint, because the element is already a texture on the GPU and only its matrix changes. `top` and `left` trigger layout. That is why chessground moves pieces with `style.transform = translate(x, y)`: a piece sliding across the board never makes the browser re-lay-out the page.

### Frame budget

At 60 Hz a frame is 1000/60, about **16.7 ms**, and the browser needs a few milliseconds of it for itself, so your script has roughly 10 ms. At 120 Hz (iPad Pro) it is 8 ms. Low-end Android CPUs can be 4 to 6 times slower than a laptop, so 3 ms of script on a laptop can be 15 ms on the phone. Miss a frame and an animation stutters. Input latency is judged more harshly: a drag where the piece trails the finger by more than a couple of frames feels broken, so touch handlers must be cheap and must not trigger layout.

### DOM vs SVG vs Canvas

| | DOM (HTML elements) | SVG | Canvas |
| --- | --- | --- | --- |
| Model | Retained: browser keeps a tree | Retained: tree of shapes | Immediate: you draw pixels, browser remembers nothing |
| Hit testing, events | Free | Free per shape | Yours to compute |
| Styling and theming | CSS, variables | CSS (mostly) | Yours |
| Accessibility | Free (roles, focus, text) | Good if you add roles | None: one bitmap, you need a parallel DOM |
| Scales to | Hundreds to low thousands of nodes | Hundreds of shapes | Tens of thousands of sprites |
| Crisp at any DPR | Yes | Yes | Only if you handle `devicePixelRatio` |

A chess board has 64 squares and at most 32 pieces, so it is nowhere near the point where canvas wins. Canvas pays off for charts with many thousands of points or games. For a board it mostly costs accessibility and theming.

### Declarative (virtual DOM) vs imperative (direct DOM)

React is **declarative**: you describe the UI for the current state, React builds a virtual tree, **diffs** it against the previous one (reconciliation) and applies the minimal DOM changes. This is excellent for application UI, but each render still walks the whole description, and every extra element is extra work. A React tree that creates an SVG component for every piece of every board (react-chessboard) means thousands of components and tens of thousands of DOM nodes for a list of mini boards.

**Imperative** libraries such as chessground own a small piece of DOM and mutate it directly with exactly the writes needed. They are faster for hot, tightly-scoped widgets, but React does not know about the nodes inside, so you integrate them with an adapter: create once, update through the library's API when props change, destroy on unmount, and never let React re-render that subtree. Treat it as a foreign island with a typed door.

## Where Kingside uses it

- `docs/adr/0004-board-renderer.md`: chose an imperative DOM + transform renderer (chessground) inside a React `Board` wrapper, and put the accessibility layer, which is a normal declarative React tree, next to it.
- The 100-mini-board measurements there: 5,106 vs 43,607 DOM nodes, and 5 ms vs 305 ms of script per move at 4x CPU slowdown.
- Canvas was rejected mainly because of accessibility and theming, not speed.

## Try it

1. Open Chrome DevTools, Performance tab, set CPU throttling to 4x, record while dragging a piece on lichess.org, and look at the frames row. Which tasks run each frame? Is any layout or paint?
2. In the Elements tab, select a piece and change `transform` in the style: nothing else repaints. Now try `left` on a normal absolutely-positioned element and enable Rendering > Paint flashing.
3. Count `document.getElementsByTagName('*').length` on a page with many boards.

## Further reading

- web.dev: [Rendering performance](https://web.dev/articles/rendering-performance) and [Stick to compositor-only properties](https://web.dev/articles/stick-to-compositor-only-properties-and-manage-layer-count)
- Chrome for Developers: [RAIL performance model](https://web.dev/articles/rail) and [Interaction to Next Paint](https://web.dev/articles/inp)
- React docs: [Preserving and resetting state](https://react.dev/learn/preserving-and-resetting-state) and [You might not need an effect](https://react.dev/learn/you-might-not-need-an-effect) (synchronising with non-React widgets)
- MDN: [Canvas accessibility](https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API/Tutorial/Hit_regions_and_accessibility)
- Chessground source: [`render.ts`](https://github.com/lichess-org/chessground/blob/master/src/render.ts) and [`util.ts`](https://github.com/lichess-org/chessground/blob/master/src/util.ts) (`translate`)
