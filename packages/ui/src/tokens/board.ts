/**
 * Board tokens: a separate group from UI tokens (ADR 0004, #160). They are NOT tied
 * to light/dark, because a board theme is the user's choice (green, blue, wood)
 * independent of the app chrome. The default values live on `:root`; each extra
 * theme is a CSS class (`.board-theme-<name>`) that overrides the same variables,
 * which is exactly the `boardTheme: string` prop of the `Board` contract.
 */
export const boardTokenNames = [
  "square-light",
  "square-dark",
  "square-selected",
  "last-move",
  "check",
  "move-hint",
  "capture-hint",
  "coordinate-on-light",
  "coordinate-on-dark",
  "brush-green",
  "brush-red",
  "brush-blue",
  "brush-yellow",
  "brush-opacity",
] as const;

export type BoardToken = (typeof boardTokenNames)[number];
export type BoardTheme = Readonly<Record<BoardToken, string>>;

const shared = {
  "square-selected": "rgb(20 85 30 / 0.5)",
  "last-move": "rgb(155 199 0 / 0.41)",
  check: "rgb(235 60 60 / 0.65)",
  "move-hint": "rgb(20 85 30 / 0.5)",
  "capture-hint": "rgb(20 85 0 / 0.5)",
  "brush-green": "#15781b",
  "brush-red": "#882020",
  "brush-blue": "#003088",
  "brush-yellow": "#e68f00",
  "brush-opacity": "0.8",
} as const;

export const boardThemes: Readonly<Record<string, BoardTheme>> = {
  green: {
    ...shared,
    "square-light": "#eeeed2",
    "square-dark": "#4f7a3a",
    "coordinate-on-light": "#3d5f2c",
    "coordinate-on-dark": "#fafae6",
  },
  blue: {
    ...shared,
    "square-light": "#dee3e6",
    "square-dark": "#4a6c8c",
    "coordinate-on-light": "#35506b",
    "coordinate-on-dark": "#eef3f7",
  },
};

export const defaultBoardTheme = "green";
