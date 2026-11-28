/**
 * Primitive palette: raw colour values with no meaning attached. Components never
 * reference these; they reference semantic tokens (see theme.ts), which point here.
 * Neutral steps are numbered like a lightness ramp (0 = white, 950 = near black).
 */
export const palette = {
  neutral: {
    0: "#ffffff",
    50: "#f6f8fa",
    100: "#eaeef2",
    200: "#d0d7de",
    300: "#afb8c1",
    400: "#8c959f",
    500: "#6e7781",
    600: "#57606a",
    700: "#424a53",
    800: "#2d333b",
    850: "#1c2128",
    900: "#151a21",
    950: "#0d1117",
    text: "#1f2328",
    textDark: "#e6edf3",
    mutedDark: "#9da7b3",
  },
  blue: {
    100: "#ddf4ff",
    300: "#54aeff",
    400: "#6cb6ff",
    500: "#388bfd",
    600: "#0969da",
    700: "#0550ae",
    900: "#0a2a5c",
  },
  green: {
    100: "#dafbe1",
    400: "#3fb950",
    600: "#1a7f37",
    700: "#116329",
    900: "#0f3a1d",
  },
  amber: {
    100: "#fff8c5",
    400: "#d4a72c",
    600: "#9a6700",
    700: "#7d4e00",
    900: "#3d2e00",
  },
  red: {
    100: "#ffebe9",
    400: "#ff7b72",
    600: "#cf222e",
    700: "#a40e26",
    900: "#4a1217",
  },
} as const;
