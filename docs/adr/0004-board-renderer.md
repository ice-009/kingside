# 4. Board renderer: wrap chessground behind a `Board` interface

- Status: Proposed
- Date: 2026-11-28

## Context

The board is the most used and most performance-sensitive component in Kingside. It appears full size in analysis and review, as 100+ mini boards in database and opening lists, on desktop (Tauri), in a PWA and in Capacitor WebViews on iPad and low-end Android. Issues #224 (rendering), #228 (move input) and #231 (arrows and shapes) all depend on this choice, and #200 requires WCAG 2.2 AA.

What we need from a renderer:

| Need | Source |
| --- | --- |
| FEN and arbitrary and Chess960 positions, flip, last-move and check highlights | #224 |
| Piece sets and board themes through CSS tokens, coordinates in/out/off, container-query sizing | #224, #160 |
| Animation that respects `prefers-reduced-motion` | #224 |
| 100 mini boards without jank | #224 |
| Drag, tap-tap, legal destination hints, touch, pointer events, promotion | #228 |
| Arrows and circles (user-drawn and programmatic layers), `onShapesChange` | #231 |
| Screen reader semantics, keyboard cursor, live announcements | #224, #228, #200 |
| AGPL-3.0 compatible licence (ADR 0003) | #220 |

## Options considered

All facts were checked on 2026-11-28 against the repositories and the npm registry.

| | chessground | react-chessboard | cm-chessboard | chessboard.js | Custom (React + DOM/SVG) | Custom (Canvas) |
| --- | --- | --- | --- | --- | --- | --- |
| Package | `@lichess-org/chessground` 10.5.0 | `react-chessboard` 5.12.4 | `cm-chessboard` 8.15.8 | `@chrisoakman/chessboardjs` 1.0.0 | n/a | n/a |
| Licence | GPL-3.0-or-later | MIT | MIT | MIT | AGPL-3.0 (ours) | AGPL-3.0 |
| Last release | 2026-10-20 (v10.5.0) | 2026-11-22 | 2026-11-19 | 2022-04 (repo last push 2024-04) | n/a | n/a |
| Rendering | DOM elements moved with CSS `transform: translate()`, SVG overlay for shapes | React tree of SVG pieces, `@dnd-kit` for drag | SVG, built-in extensions | DOM, jQuery era | DOM with `transform`, SVG overlay | `<canvas>` |
| Minified + gzip, JS only | 12.6 KB (measured) | about 23 KB over React (measured: 83.1 KB total vs 60.2 KB for React alone), includes dnd-kit | 8.6 KB (measured) | not measured, unmaintained | our code, estimate 5-8 KB | our code |
| Premove | yes | no | no | no | we build it | we build it |
| Arrows and circles | yes, plus auto-shapes API (suits #231) | arrows prop, right-click callback | arrows and markers extensions | no | we build it | we build it |
| Touch | `touchstart/move/end` plus mouse events, not pointer events | via dnd-kit | touch and mouse events | partial | pointer events | pointer events |
| A11y out of the box | none: no `role`, `aria-*` or `tabindex` in `src/`; open issue lichess-org/chessground#158 "Accessibility with screen readers" | some: `aria-live`, `tabindex`, `aria-roledescription` | most: promotion dialog with focus handling and a live region, plus an accessibility extension that renders a move form and a position table | none | we build it | worst: canvas is one opaque bitmap, a parallel DOM is mandatory |
| Maintenance risk | Low: runs lichess.org; 30 contributors, releases roughly monthly, 1.4k stars | Medium: single main maintainer, very active | Medium: single maintainer, very active | High: effectively abandoned | On us | On us |
| Effort to reach #224/#228/#231 | Low: wrapper plus a11y layer | Medium: fight drag/animation limits, heavy DOM | Medium | High | High (about the whole of chessground's `drag.ts`, `anim.ts`, `draw.ts`, `premove.ts`) | Higher |

### Measurements

A throwaway harness (not committed) mounted 100 boards of 96 px and applied five FEN changes (1.e4 c5 2.Nf3 Nc6 3.d4) to all of them, with animation on. It ran in headless desktop Chrome through Playwright with CDP CPU throttling at 1x and 4x. A "custom" baseline was a 40-line React component positioning pieces with `transform`. Pieces were plain coloured circles for chessground and the custom board (react-chessboard draws its own SVG pieces), so the table compares DOM and update cost, not paint cost of artwork. One run per cell, so treat differences under about 2x as noise.

| Implementation | DOM nodes for 100 boards | Update JS time per move (all 100 boards), 1x / 4x CPU | Mount, 1x / 4x |
| --- | --- | --- | --- |
| chessground | 5,106 | 1.6 ms / 5.4 ms | 230 ms / 84 ms (1x run includes JIT warm-up) |
| react-chessboard | 43,607 | 88.9 ms / 304.9 ms | 146 ms / 456 ms |
| custom React + transform | 3,407 | 3.1 ms / 11.7 ms | 9 ms / 33 ms |

What the numbers say: a board that renders pieces as SVG React trees is about 8x heavier in DOM and about 50x slower to update than one that moves a few elements with `transform`. At 4x CPU slowdown (roughly a low-end Android core) react-chessboard needs about 300 ms of script per move across 100 boards, which blows the 16 ms frame budget. Chessground and a minimal custom board both stay far below it. Chessground's 5.4 ms at 4x is for all 100 boards at once.

What the numbers do not say: the frame-delta data from the harness was unusable (headless Chrome capped `requestAnimationFrame` at about 30 fps in every run, including the baselines), so we have no measured frame times. We also have not tested on a real iPad (WKWebView) or real Android hardware. The acceptance criteria asking for a Storybook prototype of both options with frame times are therefore **not met**; Storybook is not scaffolded yet (#220 is blocked by design tokens). #224 must re-measure on devices as its own acceptance criterion.

## Decision

Use **chessground** (`@lichess-org/chessground`, pinned exactly) as the rendering and pointer-input engine, wrapped by a Kingside-owned `Board` component in `packages/ui`. Build the accessibility layer ourselves around it. Treat chessground as replaceable behind the `BoardProps` contract below.

Reasons:

1. **It is the only option that already satisfies the hard parts.** Drag with ghost piece, tap-tap, premove, legal-destination hints, animation, SVG shapes with an auto-shapes layer and flip are done and the board of lichess.org. Writing equivalent code ourselves is the largest line item in #224, #228 and #231.
2. **Performance model.** It writes DOM only when something changed (its own DOM diff, `render.ts`) and positions pieces with `style.transform`. Transforms are handled by the compositor and skip layout and paint of the rest of the page (see learning note 0004). It was the lightest implementation measured per move on the 100-board test, 12.6 KB gzipped, no dependencies.
3. **Licence.** GPL-3.0-or-later. GPLv3 section 13 explicitly lets a GPLv3 work be combined with an AGPLv3 work: the GPL terms continue to apply to the GPL part, the AGPL network clause applies to the combined whole. ADR 0003 already lists chessground as compatible. Obligations: ship the licence text and notices, and keep source available, which the AGPL already requires of us. Not a problem for a public AGPL project, and a reason not to choose it if we ever wanted a proprietary fork.
4. **Theming through CSS only.** Pieces and squares are styled by class and CSS variables, which maps directly onto board tokens kept separate from UI tokens (#160) and onto user piece sets and themes (#224).
5. **Maintenance risk is the lowest of all options** because Lichess depends on it.

Accessibility is the honest weak spot. Chessground has no ARIA or keyboard support and an open upstream issue (lichess-org/chessground#158). Every option except possibly cm-chessboard needs us to build this anyway, and #220 itself notes it. The plan is a **parallel semantic layer** owned by `Board`: a visually hidden `role="grid"` of square buttons with roving `tabindex`, a polite live region announcing SAN, and the SAN/UCI text input from #228. The canvas of chessground stays `aria-hidden`. This layer is renderer-independent, so it also survives a future swap.

Chessground needs these adaptations, all to be handled inside the wrapper:

- It is imperative. The React wrapper creates it once in `useLayoutEffect`, calls `api.set(config)` when props change, and calls `api.destroy()` on unmount. The wrapper must not re-create the instance on re-render and must keep the object in a ref. Keep callbacks in refs so they are never stale.
- It uses touch plus mouse events, not pointer events. We keep `touch-action: none` on the board only (#228) and add a pointer-based path for pen if tests show a gap.
- `movable.dests` is a `Map<Key, Key[]>`. The wrapper converts from chess-core's move list. For Chess960 the wrapper offers the king-to-rook-square destination (and the two-square destination where unambiguous), as chessground has no chess logic.
- Promotion is not built in. We render our own dialog (#228).

### The `Board` contract

Public surface in `packages/ui`; no chessground type may appear in it.

```ts
export type Color = "white" | "black";
export type Square = string; // "a1".."h8"; chess-core owns the stricter type
export type Shape = {
  orig: Square;
  dest?: Square; // omitted for a circle
  brush: "green" | "red" | "blue" | "yellow";
  layer?: "user" | "auto"; // auto = engine/review arrows, never mixed with user shapes
  opacity?: number;
};
export type BoardMove = { from: Square; to: Square; promotion?: "q" | "r" | "b" | "n" };

export interface BoardProps {
  fen: string; // any FEN, including Chess960
  orientation: Color;
  lastMove?: [Square, Square];
  check?: Square; // king square in check
  turnColor?: Color;
  /** Legal moves; the board never emits a move that is not in this map. */
  dests?: ReadonlyMap<Square, readonly Square[]>;
  movable?: "none" | "white" | "black" | "both"; // "both" for analysis
  readOnly?: boolean;
  shapes?: readonly Shape[]; // programmatic layer
  coordinates?: "inside" | "outside" | "hidden";
  size?: "fluid" | "mini"; // mini: size-locked, no input, no a11y grid
  animation?: boolean; // forced off when prefers-reduced-motion
  pieceSet: string; // CSS class from the theme
  boardTheme: string;
  announce?: (message: string) => void; // optional hook, default: internal live region
  onMove?: (move: BoardMove, san: string) => void; // same event for drag, tap, keyboard
  onShapesChange?: (shapes: readonly Shape[]) => void; // user-drawn only
  onSquareSelect?: (square: Square | null) => void;
}
```

Rules: pure props in, events out; illegal moves never reach `onMove`; `onMove` is emitted once however the move was input; the component holds no game state beyond what is needed for an in-progress drag.

### Component boundary

```mermaid
graph TD
  app[apps/web, desktop, mobile screens] --> board["Board (packages/ui)\nBoardProps contract"]
  board --> adapter["ChessgroundAdapter\nimperative wrapper:\ncreate, set, destroy"]
  board --> a11y["A11y layer\nrole=grid, roving tabindex,\nlive region, SAN input"]
  board --> promo["Promotion dialog"]
  adapter --> cg["@lichess-org/chessground\nDOM + CSS transform + SVG shapes"]
  board -.->|dests, SAN| core[packages/chess-core]
  tokens["Board tokens (#160)\npiece set, square colours"] --> cg
  swap["Alternative adapter\n(own SVG renderer)"] -.->|same contract| board
```

Everything above the `ChessgroundAdapter` box is renderer-independent.

## Consequences

Easier:

- #224, #228 and #231 become wrapper, theme and a11y work rather than renderer work. Premove, shapes and animation come for free.
- Mini boards are cheap. Measured update cost per move is the lowest of the real libraries. If 100 mini boards still prove heavy on devices, `size="mini"` can render static SVG with no chessground instance at all, which the contract already allows.

Harder or riskier:

- **GPL coupling.** The licence is permanent for our distribution. Fine under AGPL; recorded so nobody proposes a dual-licensed commercial build later without replacing the board.
- **Package name changed.** The old npm name `chessground` is frozen at 9.2.1 (2025-05); current releases are `@lichess-org/chessground`. Pin the scoped name exactly. ADR 0003 refers to it as "chessground", which is still correct.
- **Upstream is shaped by Lichess.** API changes follow Lichess needs; there was a major version bump (9.2.1 in May 2025 to 10.x in Sep 2026). Pinning plus an adapter-level contract test suite contains this.
- **A11y is our job** and is real work (grid, live region, focus management, VoiceOver/TalkBack testing as per #200).
- **Touch events not pointer events** may need a shim for pen input.
- **Unmeasured on real devices.** iPad Safari and low-end Android numbers are still to be collected in #224.

### Exit plan

1. Components and screens import only `Board` and `BoardProps` from `packages/ui`; lint rule forbids importing `@lichess-org/chessground` outside `packages/ui/src/board/chessground-adapter`.
2. A renderer-agnostic **contract test suite** (Vitest + Playwright with touch emulation) runs against whichever adapter is active: illegal moves never reach `onMove`, one `onMove` per input method, shapes round-trip, flip, reduced-motion.
3. The a11y layer and promotion dialog live outside the adapter, so they are not rewritten.
4. To swap, write a second adapter (for example an SVG renderer using `transform`, which the prototype baseline suggests costs about the same per move), run the contract suite against it, switch by a build flag, and remove the old adapter. Piece sets and board themes are CSS classes and keep working if the new renderer uses the same class names.
5. Triggers to revisit this ADR: chessground becomes unmaintained for 12 months, a licence change, a showstopper touch or WebView bug that upstream will not fix, or an a11y need that the parallel layer cannot satisfy.

### Rejected options

- **react-chessboard.** Best React ergonomics and a permissive licence, but SVG-per-piece React trees are about 8x heavier in the DOM and about 50x slower per move in our 100-board test, and it has no premove. It would force us to build a separate lightweight mini board anyway.
- **cm-chessboard.** Light, SVG, has the most accessibility work done, and has arrows and a promotion dialog. It is a close second. It is maintained mainly by one person, has no premove, and its extension model and imperative DOM-class API are less proven at our scale. A good fallback adapter candidate, particularly if its a11y extension turns out to be better than a layer we write.
- **chessboard.js.** Unmaintained since 2022, jQuery-era, no shapes.
- **Custom renderer now.** Only about 40 lines to draw and animate pieces, but drag/touch edge cases, snap-back, ghost pieces, premove, arrows that snap to knight moves, flip animation and Chess960 handling are months of work on the critical path, and the saving (no GPL coupling, which we do not mind) is small. Reserved as the exit path.
- **Canvas.** Gives the cheapest drawing of thousands of sprites, which we do not need. Hit testing, text and HiDPI crispness are ours to manage, theming by CSS is lost, and accessibility needs a full parallel DOM. No performance win at 64 squares and at most 32 pieces.
