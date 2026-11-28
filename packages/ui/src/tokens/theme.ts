import { palette as p } from "./palette.ts";

/**
 * Semantic colour tokens: names describe a *job* ("text on the page", "danger
 * border"), values come from the palette. A theme is just a different mapping of
 * the same names, so components never know which theme is active.
 */
export const colorTokenNames = [
  "surface-page",
  "surface-raised",
  "surface-sunken",
  "surface-overlay",
  "text-primary",
  "text-secondary",
  "text-link",
  "text-on-accent",
  "border-subtle",
  "border-strong",
  "accent",
  "accent-hover",
  "accent-subtle",
  "success",
  "success-subtle",
  "success-solid",
  "warning",
  "warning-subtle",
  "warning-solid",
  "danger",
  "danger-subtle",
  "danger-solid",
  "text-on-solid",
  "focus-ring",
  "shadow-color",
] as const;

export type ColorToken = (typeof colorTokenNames)[number];
export type ThemeColors = Readonly<Record<ColorToken, string>>;
export type ThemeName = "light" | "dark";

export const light: ThemeColors = {
  "surface-page": p.neutral[0],
  "surface-raised": p.neutral[0],
  "surface-sunken": p.neutral[50],
  "surface-overlay": p.neutral[0],
  "text-primary": p.neutral.text,
  "text-secondary": p.neutral[600],
  "text-link": p.blue[600],
  "text-on-accent": p.neutral[0],
  "border-subtle": p.neutral[200],
  "border-strong": p.neutral[500],
  accent: p.blue[600],
  "accent-hover": p.blue[700],
  "accent-subtle": p.blue[100],
  success: p.green[700],
  "success-subtle": p.green[100],
  "success-solid": p.green[700],
  warning: p.amber[700],
  "warning-subtle": p.amber[100],
  "warning-solid": p.amber[700],
  danger: p.red[700],
  "danger-subtle": p.red[100],
  "danger-solid": p.red[700],
  "text-on-solid": p.neutral[0],
  "focus-ring": p.blue[600],
  "shadow-color": "rgb(31 35 40 / 0.15)",
};

export const dark: ThemeColors = {
  "surface-page": p.neutral[950],
  "surface-raised": p.neutral[850],
  "surface-sunken": p.neutral[900],
  "surface-overlay": p.neutral[800],
  "text-primary": p.neutral.textDark,
  "text-secondary": p.neutral.mutedDark,
  "text-link": p.blue[400],
  "text-on-accent": p.neutral[950],
  "border-subtle": p.neutral[800],
  "border-strong": p.neutral[400],
  accent: p.blue[400],
  "accent-hover": p.blue[300],
  "accent-subtle": p.blue[900],
  success: p.green[400],
  "success-subtle": p.green[900],
  "success-solid": p.green[400],
  warning: p.amber[400],
  "warning-subtle": p.amber[900],
  "warning-solid": p.amber[400],
  danger: p.red[400],
  "danger-subtle": p.red[900],
  "danger-solid": p.red[400],
  "text-on-solid": p.neutral[950],
  "focus-ring": p.blue[400],
  "shadow-color": "rgb(1 4 9 / 0.6)",
};

export const themes: Readonly<Record<ThemeName, ThemeColors>> = { light, dark };

export type Strictness = "text" | "large-text" | "ui";

/** Minimum WCAG 2.2 AA ratio for each kind of pair (SC 1.4.3 and 1.4.11). */
export const minimumRatio: Readonly<Record<Strictness, number>> = {
  text: 4.5,
  "large-text": 3,
  ui: 3,
};

export interface ContrastPair {
  readonly fg: ColorToken;
  readonly bg: ColorToken;
  readonly kind: Strictness;
}

/**
 * Every foreground/background combination a component is allowed to use. The
 * contrast test checks all of them in every theme; adding a pair here is how you
 * "register" a new combination, and a failing ratio is a design bug, not a test bug.
 */
export const contrastPairs: readonly ContrastPair[] = [
  ...(["surface-page", "surface-raised", "surface-sunken", "surface-overlay"] as const).flatMap(
    (bg): ContrastPair[] => [
      { fg: "text-primary", bg, kind: "text" },
      { fg: "text-secondary", bg, kind: "text" },
      { fg: "text-link", bg, kind: "text" },
      { fg: "accent", bg, kind: "ui" },
      { fg: "border-strong", bg, kind: "ui" },
      { fg: "focus-ring", bg, kind: "ui" },
      { fg: "success", bg, kind: "text" },
      { fg: "warning", bg, kind: "text" },
      { fg: "danger", bg, kind: "text" },
    ],
  ),
  { fg: "text-on-accent", bg: "accent", kind: "text" },
  { fg: "text-on-accent", bg: "accent-hover", kind: "text" },
  { fg: "text-primary", bg: "accent-subtle", kind: "text" },
  { fg: "text-link", bg: "accent-subtle", kind: "text" },
  { fg: "success", bg: "success-subtle", kind: "text" },
  { fg: "warning", bg: "warning-subtle", kind: "text" },
  { fg: "danger", bg: "danger-subtle", kind: "text" },
  { fg: "text-on-solid", bg: "success-solid", kind: "text" },
  { fg: "text-on-solid", bg: "warning-solid", kind: "text" },
  { fg: "text-on-solid", bg: "danger-solid", kind: "text" },
];
