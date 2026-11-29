import { ResponsiveShell, type ShellLinkProps, type ShellNavItem } from "@kingside/ui";
import { Suspense } from "react";
import { Link, Outlet, useLocation } from "react-router";
import { activeNavId, NAV_ITEMS } from "./nav.tsx";
import { RouteError } from "./RouteError.tsx";

/** Teaches the router-agnostic shell how to draw a link: a client-side `<Link>`. */
const renderLink = (item: ShellNavItem, props: ShellLinkProps) => (
  <Link to={item.href} {...props} />
);

/** Root layout route: responsive navigation (#195) around the routed page. */
export function AppShell() {
  const { pathname } = useLocation();
  return (
    <ResponsiveShell
      items={NAV_ITEMS}
      activeId={activeNavId(pathname)}
      renderLink={renderLink}
      brand={<span>Kingside</span>}
    >
      <Suspense fallback={<p className="muted">Loading…</p>}>
        <Outlet />
      </Suspense>
    </ResponsiveShell>
  );
}

/** Root layout route: the shell, with an error boundary that keeps the nav alive. */
export const shellRoute = { Component: AppShell, ErrorBoundary: RouteError } as const;
