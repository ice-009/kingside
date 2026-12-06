import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { ResponsiveShell } from "./ResponsiveShell.tsx";
import type { ShellNavItem } from "./types.tsx";

const Dot = () => (
  <svg className="ks-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <circle cx="12" cy="12" r="8" fill="currentColor" />
  </svg>
);

const items: ShellNavItem[] = [
  { id: "games", label: "Games", href: "#games", icon: <Dot /> },
  { id: "openings", label: "Openings", href: "#openings", icon: <Dot /> },
  { id: "review", label: "Review", href: "#review", icon: <Dot /> },
  { id: "players", label: "Players", href: "#players", icon: <Dot />, overflow: true },
  { id: "settings", label: "Settings", href: "#settings", icon: <Dot />, overflow: true },
];

const meta = {
  title: "Layout/ResponsiveShell",
  component: ResponsiveShell,
  args: {
    items,
    activeId: "games",
    brand: <strong>Kingside</strong>,
    navLabel: "Main",
    children: <p style={{ padding: "var(--space-4)" }}>Page content</p>,
  },
  argTypes: {
    layout: { control: "inline-radio", options: [undefined, "sidebar", "rail", "tabbar"] },
  },
} satisfies Meta<typeof ResponsiveShell>;
export default meta;

type Story = StoryObj<typeof meta>;

/**
 * No `layout` prop: the shell measures the viewport. Pick Phone, Tablet or Desktop in the
 * viewport toolbar and the navigation changes shape, exactly as it does in the app.
 */
export const Responsive: Story = {
  args: { secondary: <p style={{ padding: "var(--space-4)" }}>Side panel</p> },
};

export const Sidebar: Story = { args: { layout: "sidebar" } };
export const Rail: Story = { args: { layout: "rail" } };

/** `globals` pin the theme for one story, so CI checks dark-theme contrast too. */
export const SidebarDark: Story = { args: { layout: "sidebar" }, globals: { theme: "dark" } };

/** Interaction test: the "More" button opens the overflow sheet and Escape closes it. */
export const TabBarWithMoreSheet: Story = {
  args: { layout: "tabbar" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "More" }));
    const sheet = within(canvasElement.ownerDocument.body).getByRole("dialog", { name: "More" });
    await expect(within(sheet).getByRole("link", { name: "Settings" })).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect(canvas.queryByRole("dialog")).toBeNull();
  },
};
