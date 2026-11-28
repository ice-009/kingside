# 0014 · Design systems as an API: tokens, themes and contrast

## The idea

A design system is an API whose callers are components and whose return value is pixels. Like any API it needs a stable vocabulary, one source of truth and tests. **Design tokens** are that vocabulary: named values (colour, spacing, type size, radius, shadow, duration) that components reference instead of hard-coding `#1f6feb` or `13px`.

### Primitive versus semantic tokens

Two layers, and the split is the whole trick:

- **Primitive** tokens say what a value *is*: `blue.600 = #0969da`. They form a palette and have no meaning.
- **Semantic** tokens say what a value is *for*: `color-text-link`, `color-surface-raised`, `color-danger`. Each theme maps the same semantic names to different primitives.

Components only ever use semantic names. Dark mode is then not "restyle every component", it is "swap one mapping". Compare an interface and its implementations: the semantic name is the interface, each theme is an implementation. The test of a good semantic name is that it still makes sense when the value flips (`color-text-primary` does; `color-black` does not).

### One source of truth, generated outputs

The TypeScript in `packages/ui/src/tokens` is the source. CSS custom properties (`tokens.css`, `board-tokens.css`) are *generated* from it by `scripts/generate-tokens.ts` and committed. A test regenerates the CSS in memory and compares it with the committed file, so the two can never silently drift (the same idea as a lockfile check in CI). Why generate at all? CSS variables are the runtime format everyone can use (React, a Tauri window, a Storybook story, a plain HTML page, no JS runtime and no CSS-in-JS cost), while TypeScript gives autocomplete, exhaustiveness (`Record<ColorToken, string>` fails to compile if a theme forgets a token) and a place to run tests such as contrast checks.

### Theming with CSS custom properties

Custom properties inherit, so setting them on `<html>` re-themes the whole tree with no re-render. Kingside's cascade:

1. `:root` holds the light theme (the default and the fallback if CSS media queries are unsupported).
2. `@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { ... } }` applies dark when the OS asks for it, unless the user explicitly chose light.
3. `:root[data-theme="dark"] { ... }` applies dark when the user explicitly chose it.

So the preference order is: explicit choice, then OS, then light. "System" simply means *no attribute*. `color-scheme` is set alongside so built-in controls and scrollbars follow.

**No flash of wrong theme.** An explicit choice lives in `localStorage`, which only JavaScript can read, and the React bundle loads after first paint. If the attribute is set late, a dark-mode user who chose "light" sees a dark flash. The fix is a tiny synchronous inline `<script>` in `<head>` that reads the saved value and sets `data-theme` before the stylesheet paints (`themeInitScript` in `theme-init.ts`). Pure `prefers-color-scheme` needs no script because it is CSS. Reduced motion works the same way: a media query zeroes the duration tokens, so every transition that uses them honours the setting for free.

### WCAG contrast maths

WCAG measures legibility as a **contrast ratio** between two colours:

1. Convert each 8-bit sRGB channel `c` to `s = c / 255`, then undo the gamma curve: `s / 12.92` if `s <= 0.04045`, else `((s + 0.055) / 1.055) ^ 2.4`.
2. **Relative luminance** `L = 0.2126 R + 0.7152 G + 0.0722 B` (green dominates because the eye is most sensitive to it).
3. `ratio = (L_lighter + 0.05) / (L_darker + 0.05)`, from 1:1 (same colour) to 21:1 (black on white). The 0.05 models ambient light so pure black is not infinitely strong.

Level AA (WCAG 2.2) requires **4.5:1** for normal text, **3:1** for large text (18.66px bold or 24px) and **3:1** for UI components and graphics needed to understand a control (SC 1.4.11: borders of inputs, focus rings, icons). Translucent colours are first composited over their background (`fg * alpha + bg * (1 - alpha)`), then measured.

### Testing it automatically

Contrast is a property you can compute, so it belongs in the test suite, not in a design review. `theme.ts` lists every foreground/background pair components may use (`contrastPairs`); `contrast.test.ts` runs each one in each theme and fails below its minimum. Changing a palette value that breaks a pair turns CI red with the pair's name. The maths itself is checked against known anchors (white/black is 21:1, `#767676` on white is 4.54:1). What the test cannot do: judge hover or disabled states you did not list, text over images, or colour-blind safety. Pairs are an allow-list, so a new combination must be added to be both allowed and tested.

## How Kingside uses it

- `packages/ui/src/tokens/palette.ts` (primitives), `theme.ts` (semantic light and dark mappings plus the pair allow-list), `scales.ts` (type, 4px spacing, radius, z-index, motion, elevation), `board.ts` (board tokens), `css.ts` (generator), `contrast.ts` (WCAG maths), `theme-init.ts` (runtime switch and the inline script).
- Board tokens are a separate group and a separate stylesheet. A board theme is the user's choice (green, blue, wood) independent of light/dark, and a theme is a class (`.board-theme-blue`) that overrides the same `--board-*` variables, matching the `boardTheme` prop in ADR 0004.
- `apps/web/src/styles.css` imports both stylesheets and uses only semantic variables.

## Further reading

- [WCAG 2.2: Contrast (Minimum), SC 1.4.3](https://www.w3.org/TR/WCAG22/#contrast-minimum) and [Non-text Contrast, SC 1.4.11](https://www.w3.org/TR/WCAG22/#non-text-contrast)
- [W3C Design Tokens Format Module](https://tr.designtokens.org/format/) (the interchange format Kingside may adopt later)
- [MDN: `prefers-color-scheme`](https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-color-scheme), [`prefers-reduced-motion`](https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-reduced-motion) and [`color-scheme`](https://developer.mozilla.org/en-US/docs/Web/CSS/color-scheme)
