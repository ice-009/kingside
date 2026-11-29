import type { ShellNavItem } from "@kingside/ui";
import { matchPath } from "react-router";
import { DatabaseIcon, HomeIcon, OpeningsIcon, ReviewIcon } from "./icons.tsx";

/** The app owns its destinations; the shell in @kingside/ui only draws them. */
export const NAV_ITEMS: readonly ShellNavItem[] = [
  { id: "home", label: "Home", href: "/", icon: <HomeIcon /> },
  { id: "review", label: "Review", href: "/review", icon: <ReviewIcon /> },
  { id: "database", label: "Database", href: "/database", icon: <DatabaseIcon /> },
  // Behind "More" on phones: the least-used of the four destinations.
  { id: "openings", label: "Openings", href: "/openings", icon: <OpeningsIcon />, overflow: true },
];

/** Which item owns this URL. `/games/42` belongs to Database, so that item stays lit. */
export function activeNavId(pathname: string): string | undefined {
  if (matchPath({ path: "/", end: true }, pathname)) return "home";
  for (const item of NAV_ITEMS) {
    if (item.href !== "/" && matchPath({ path: item.href, end: false }, pathname)) return item.id;
  }
  if (matchPath({ path: "/games/*" }, pathname) || matchPath({ path: "/players/*" }, pathname)) {
    return "database";
  }
  return undefined;
}
