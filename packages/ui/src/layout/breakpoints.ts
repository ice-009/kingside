/**
 * Where the shell changes shape. These come from the content, not from devices: the
 * sidebar needs room for a 15rem nav plus a board and a side panel (about 1200px), and
 * the rail needs room for a 5rem nav plus a readable column (about 768px). No phone or
 * tablet model is named anywhere.
 *
 * They are `em`, not `px`: in a media query `1em` is the browser's default font size
 * (16px) however the page is styled, and it scales with the user's text-size setting,
 * so someone who enlarges text gets the compact layout earlier instead of a cramped one.
 *
 * CSS cannot read custom properties inside a media query, so these live here and in
 * `useShellLayout`; `shell.css` never repeats them (it keys off `data-layout`).
 */
export const breakpoints = {
  /** At or above: icon rail instead of the bottom tab bar (768px). */
  rail: "48em",
  /** At or above: full sidebar with labels (1200px). */
  sidebar: "75em",
} as const;

export type ShellLayout = "sidebar" | "rail" | "tabbar";

export const shellQueries = {
  rail: `(min-width: ${breakpoints.rail})`,
  sidebar: `(min-width: ${breakpoints.sidebar})`,
} as const;
