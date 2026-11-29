import type { ReactNode } from "react";

/** One destination in the primary navigation. The app owns the list; the shell only draws it. */
export interface ShellNavItem {
  id: string;
  label: string;
  href: string;
  /** Decorative: the label is always rendered too, so the icon is `aria-hidden`. */
  icon: ReactNode;
  /** Goes behind "More" on phones; sidebar and rail always show every item. */
  overflow?: boolean;
}

export interface ShellLinkProps {
  className: string;
  children: ReactNode;
  "aria-current"?: "page" | undefined;
  onClick?: () => void;
}

/**
 * The shell does not import a router. The app turns an item into its router's link
 * (`<Link to=...>`), so the same shell works under React Router, Tauri and Capacitor.
 */
export type RenderShellLink = (item: ShellNavItem, props: ShellLinkProps) => ReactNode;

export const defaultRenderLink: RenderShellLink = (item, props) => (
  <a href={item.href} {...props} />
);
