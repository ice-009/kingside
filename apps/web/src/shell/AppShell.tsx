import { Suspense } from "react";
import { NavLink, Outlet } from "react-router";
import { RouteError } from "./RouteError.tsx";

const NAV = [
  { to: "/", label: "Home", end: true },
  { to: "/review", label: "Review" },
  { to: "/database", label: "Database" },
  { to: "/openings", label: "Openings" },
] as const;

/** Header + nav + content slot. The responsive layout is designed in #195. */
export function AppShell() {
  return (
    <div className="shell">
      <header className="shell-header">
        <span className="brand">Kingside</span>
        <nav aria-label="Main">
          {NAV.map((item) => (
            <NavLink key={item.to} to={item.to} end={"end" in item}>
              {item.label}
            </NavLink>
          ))}
        </nav>
      </header>
      <main className="shell-main">
        <Suspense fallback={<p className="muted">Loading…</p>}>
          <Outlet />
        </Suspense>
      </main>
    </div>
  );
}

/** Root layout route: the shell, with an error boundary that keeps the nav alive. */
export const shellRoute = { Component: AppShell, ErrorBoundary: RouteError } as const;
