import type { Decorator, Preview } from "@storybook/react-vite";
import { useEffect } from "react";
// The same four stylesheets the app imports (apps/web/src/styles.css).
import "../src/tokens.css";
import "../src/board-tokens.css";
import "../src/layout/shell.css";
import "../src/board/board.css";
import "./storybook.css";

type Theme = "light" | "dark";

/**
 * Themes are CSS: tokens.css redefines every `--color-*` variable under
 * `:root[data-theme="dark"]`. So "switching theme" is only setting that attribute, exactly
 * what the app does (see applyThemePreference), and no story needs to know about it.
 */
const withTheme: Decorator = (Story, context) => {
  const theme: Theme = context.globals["theme"] === "dark" ? "dark" : "light";
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);
  // Set during render too, so the first paint and the story tests see the right theme.
  document.documentElement.setAttribute("data-theme", theme);
  return <Story />;
};

const preview: Preview = {
  decorators: [withTheme],
  // The toolbar dropdown. `globals` are values every story can read, set from the UI or the URL.
  globalTypes: {
    theme: {
      description: "Colour theme (sets data-theme on <html>)",
      toolbar: {
        title: "Theme",
        icon: "mirror",
        items: [
          { value: "light", title: "Light" },
          { value: "dark", title: "Dark" },
        ],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: { theme: "light" },
  parameters: {
    layout: "fullscreen",
    // Phone, tablet and desktop each land in a different shell shape (breakpoints.ts):
    // under 768px tab bar, 768 to 1199px icon rail, 1200px and up full sidebar.
    viewport: {
      options: {
        phone: { name: "Phone (tab bar)", styles: { width: "390px", height: "844px" } },
        tablet: { name: "Tablet (rail)", styles: { width: "820px", height: "1180px" } },
        desktop: { name: "Desktop (sidebar)", styles: { width: "1280px", height: "800px" } },
      },
    },
    // "error" makes an axe violation fail the story test, not just show a badge in the panel.
    a11y: { test: "error" },
    controls: { matchers: { color: /(background|color)$/i } },
  },
  tags: ["autodocs"],
};

export default preview;
