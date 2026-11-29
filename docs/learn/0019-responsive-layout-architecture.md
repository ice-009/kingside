# 0019 · Responsive layout architecture: one React tree, three navigation shapes

## The idea

A responsive layout is a function from *available space* to *arrangement*. The mistakes that make it painful are asking the wrong question ("which device is this?") and answering it in the wrong place (the viewport, when the thing that matters is the width of the box a component actually lives in).

### Mobile first

Write the smallest layout as the default and add rules as space appears (`min-width`), instead of writing the desktop layout and undoing it for phones (`max-width`). The base CSS is then the cheapest and most constrained case, which is also the one on the slowest hardware, and each wider layout only adds. In `shell.css` the unqualified rules are the phone tab bar; `data-layout="rail"` and `"sidebar"` add the grid and the side navigation.

### Breakpoints come from content, not devices

Device widths change every year (and a foldable has two). Instead, widen a window until the layout breaks and put the breakpoint there. Kingside's sidebar needs about 1200px (a 15rem nav, a board and a side panel) and the rail about 768px (a 5rem nav and one readable column); no phone or tablet is named in the code (`breakpoints.ts`). Write them in `em`: in a media query `1em` is the browser's default font size, so a person who enlarges their text gets the compact layout sooner instead of a cramped one (WCAG 1.4.4, resize text). `rem` would not work here because media queries ignore the page's own font size.

### Media queries versus container queries

A media query asks about the **viewport**. A container query (`container-type: inline-size` plus `@container`) asks about the **nearest container**. Use each for what it knows:

| Question | Tool |
| --- | --- |
| Is there room for a sidebar at all? (a property of the window) | Media query, here `matchMedia` in `useShellLayout` |
| Is there room for the board *and* its side panel in this box? | Container query on `.ks-split` |

The second one is why a component stays correct when it moves: the same `Split` fills a desktop window, half a Tauri window, an iPad in Split View, or a narrow dialog, with no viewport knowledge. Components that only use container queries are portable; components that use media queries are tied to where they were first placed.

### Safe areas and platform insets

Phones have notches, rounded corners and a home indicator that draw over the page. With `viewport-fit=cover` (already in `index.html`) the page extends under them, and `env(safe-area-inset-top|right|bottom|left)` reports how much to keep clear. The tab bar pads its bottom by `env(safe-area-inset-bottom)` so the home indicator does not overlap the icons; in landscape on a notched phone the left and right insets keep content out of the cut-out. Desktop apps have a similar problem: Tauri on macOS can draw a custom title bar under the traffic-light buttons, which `--ks-titlebar-inset` and `data-tauri-drag-region` handle. The values are CSS variables, so the platform sets them and the layout code never branches on "which platform".

### Touch targets

A fingertip covers roughly 7-10mm. WCAG 2.2 SC 2.5.8 sets a **24px** minimum (AA), Apple recommends **44pt** and Material **48dp**. Kingside uses `--size-target-min` (44px) for controls and `--size-target-comfortable` (48px) for primary navigation, where a mis-tap costs a page load. A target is the *hit area*, not the icon: the icon is 24px, the link around it is 48px or more. Spacing matters as much as size; two 44px buttons with no gap still invite mis-taps.

### Why one React tree serves web, Tauri and Capacitor

Tauri and Capacitor are not ports: they host the same web content in a system WebView (WKWebView, WebView2, Android WebView). So "three apps" are one codebase plus a thin native shell, and the layout must adapt to *window size and platform insets*, never to a user-agent string. That is why `ResponsiveShell` in `packages/ui` knows nothing about a router (the app passes a `renderLink`) or a platform (CSS variables carry the difference), and why the same component is correct on a desktop window, an iPad rotating, and a phone.

## How Kingside uses it

- `packages/ui/src/layout/breakpoints.ts`: the two breakpoints, in `em`.
- `packages/ui/src/layout/useMediaQuery.ts`: `useSyncExternalStore` over `matchMedia`, read synchronously so there is no flash of the wrong layout.
- `ResponsiveShell.tsx`: picks the layout and keeps `<main>` at a stable position in the tree, so rotating a device or resizing a window **does not remount the page** and loses its state. Only the navigation siblings come and go.
- `shell.css`: mobile-first rules keyed on `data-layout`, a container query for the content split, safe-area variables, token-only values.
- `apps/web/src/shell/AppShell.tsx` and `nav.tsx`: the app owns its destinations, icons and active-route logic; the shell only draws them.

## Accessibility notes

Landmarks (`nav` with a label, one `main`, `aside` with a label, `header`), a skip link as the first focusable element, `aria-current="page"` for the active item, a visible `:focus-visible` ring from the token, DOM order equal to visual order (the tab bar comes after the content on phones), a "More" sheet that is a labelled `role="dialog"` with focus moved in, Tab kept inside, Escape to close and focus returned to its trigger, and animation durations that the reduced-motion media query zeroes.

## Further reading

- Every Layout (Heydon Pickering and Andy Bell): the Stack, Cluster and Sidebar primitives this shell borrows.
- MDN: CSS container queries, and `env()` for safe-area insets.
- WCAG 2.2: SC 2.5.8 Target Size (Minimum), SC 1.4.4 Resize Text, SC 2.4.1 Bypass Blocks.
- Apple Human Interface Guidelines: layout and safe areas; Material Design: navigation bar, rail and drawer.
