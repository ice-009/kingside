/**
 * Runtime for the theme switch. CSS does the styling; this only decides whether
 * `<html data-theme>` is set. "system" means no attribute, so the CSS falls back to
 * `prefers-color-scheme`.
 */
export type ThemePreference = "light" | "dark" | "system";

export const THEME_STORAGE_KEY = "kingside-theme";

export function parseThemePreference(value: unknown): ThemePreference {
  return value === "light" || value === "dark" ? value : "system";
}

/** Reads the saved preference; storage can throw (private mode, blocked cookies). */
export function readThemePreference(storage: Pick<Storage, "getItem">): ThemePreference {
  try {
    return parseThemePreference(storage.getItem(THEME_STORAGE_KEY));
  } catch {
    return "system";
  }
}

/** Applies a preference without a reload and persists it (no write for "system"). */
export function applyThemePreference(
  pref: ThemePreference,
  root: HTMLElement,
  storage?: Pick<Storage, "setItem" | "removeItem">,
): void {
  if (pref === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", pref);
  try {
    if (pref === "system") storage?.removeItem(THEME_STORAGE_KEY);
    else storage?.setItem(THEME_STORAGE_KEY, pref);
  } catch {
    // Persistence is best effort; the in-memory switch already happened.
  }
}

/**
 * Inline `<script>` body for `<head>`, before any stylesheet paints. It must stay
 * dependency-free and synchronous: that is the whole point (no flash of wrong theme).
 * Keep it in sync with THEME_STORAGE_KEY; a test evaluates it.
 */
export const themeInitScript = `try{var t=localStorage.getItem("${THEME_STORAGE_KEY}");if(t==="light"||t==="dark")document.documentElement.setAttribute("data-theme",t)}catch(e){}`;
