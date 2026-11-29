/**
 * Theme-independent scales. Spacing sits on a 4px grid; sizes are in rem so they
 * follow the user's browser font size (WCAG 1.4.4 resize text).
 */
export const fontFamily = {
  sans: 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  mono: 'ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace',
} as const;

export const fontSize = {
  xs: "0.75rem",
  sm: "0.875rem",
  md: "1rem",
  lg: "1.125rem",
  xl: "1.25rem",
  "2xl": "1.5rem",
  "3xl": "1.875rem",
  "4xl": "2.25rem",
} as const;

export const lineHeight = { tight: "1.25", normal: "1.5", relaxed: "1.7" } as const;
export const fontWeight = { regular: "400", medium: "500", semibold: "600", bold: "700" } as const;

/** Tabular figures keep ratings and clocks from jittering as digits change. */
export const numeric = { tabular: "tabular-nums", normal: "normal" } as const;

export const space = {
  0: "0",
  1: "0.25rem",
  2: "0.5rem",
  3: "0.75rem",
  4: "1rem",
  5: "1.25rem",
  6: "1.5rem",
  8: "2rem",
  10: "2.5rem",
  12: "3rem",
  16: "4rem",
} as const;

export const radius = {
  none: "0",
  sm: "0.125rem",
  md: "0.375rem",
  lg: "0.5rem",
  xl: "0.75rem",
  full: "9999px",
} as const;

export const zIndex = {
  base: "0",
  sticky: "100",
  dropdown: "200",
  overlay: "300",
  modal: "400",
  toast: "500",
} as const;

export const duration = { fast: "100ms", base: "200ms", slow: "320ms" } as const;
export const easing = {
  standard: "cubic-bezier(0.2, 0, 0, 1)",
  emphasized: "cubic-bezier(0.3, 0, 0, 1.2)",
} as const;

/**
 * Elevation is a shadow *shape*; its colour is the theme's `shadow-color`, because
 * a shadow that reads on white vanishes on near-black.
 */
export const elevation = {
  0: "none",
  1: "0 1px 2px var(--color-shadow-color)",
  2: "0 2px 8px var(--color-shadow-color)",
  3: "0 8px 24px var(--color-shadow-color)",
} as const;

/**
 * Sizes that components share. `target` is the minimum touch target: WCAG 2.2 SC 2.5.8
 * asks for 24px, Apple's guidelines for 44pt and Material for 48dp, so interactive
 * controls use 44px and primary navigation uses 48px. The layout sizes are the three
 * navigation shapes of the app shell (#195).
 */
export const size = {
  "target-min": "2.75rem",
  "target-comfortable": "3rem",
  sidebar: "15rem",
  rail: "5rem",
  tabbar: "3.5rem",
  "content-max": "72rem",
} as const;
