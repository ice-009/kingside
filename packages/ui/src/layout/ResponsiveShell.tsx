import { type MouseEvent, type ReactNode, useId, useRef, useState } from "react";
import type { ShellLayout } from "./breakpoints.ts";
import { Split } from "./primitives.tsx";
import { SideNav } from "./SideNav.tsx";
import { TabBar } from "./TabBar.tsx";
import { defaultRenderLink, type RenderShellLink, type ShellNavItem } from "./types.tsx";
import { useShellLayout } from "./useMediaQuery.ts";

export interface ResponsiveShellProps {
  items: readonly ShellNavItem[];
  /** Id of the item for the current route; it gets `aria-current="page"`. */
  activeId?: string | undefined;
  renderLink?: RenderShellLink;
  brand: ReactNode;
  /** Optional right-hand slot of the top bar (search or command palette trigger, user menu). */
  topBar?: ReactNode;
  /** Optional side panel next to the content; stacks under it when the content area is narrow. */
  secondary?: ReactNode;
  secondaryLabel?: string;
  navLabel?: string;
  /** Marks brand and top bar as the window drag region for Tauri's custom title bar. */
  dragRegion?: boolean;
  defaultSidebarCollapsed?: boolean;
  onSidebarCollapsedChange?: (collapsed: boolean) => void;
  /** Forces a layout instead of reading the viewport (stories, tests, screenshots). */
  layout?: ShellLayout;
  children: ReactNode;
}

/**
 * The application frame: navigation that adapts to the viewport, a skip link, and one
 * `<main>`. It is router-agnostic and platform-agnostic, so web, Tauri and Capacitor
 * mount the same component; the platform differences are CSS variables (see shell.css).
 *
 * Switching layout must not reset the page. The content wrapper sits at the same place in
 * the tree in every layout, and only the navigation siblings around it come and go, so
 * React keeps the page's state when an iPad rotates or a window is resized.
 */
export function ResponsiveShell({
  items,
  activeId,
  renderLink = defaultRenderLink,
  brand,
  topBar,
  secondary,
  secondaryLabel = "Details",
  navLabel = "Main",
  dragRegion = false,
  defaultSidebarCollapsed = false,
  onSidebarCollapsedChange,
  layout: forcedLayout,
  children,
}: ResponsiveShellProps) {
  const measured = useShellLayout();
  const layout = forcedLayout ?? measured;
  const [collapsed, setCollapsed] = useState(defaultSidebarCollapsed);
  const navId = useId();
  const mainRef = useRef<HTMLElement>(null);

  // A collapsed sidebar is drawn as the rail; the rail variant has no toggle of its own.
  const sideVariant = layout === "sidebar" && !collapsed ? "sidebar" : "rail";
  const showSide = layout !== "tabbar";

  const skip = (event: MouseEvent<HTMLAnchorElement>) => {
    // Focus the target ourselves: a hash change would add a history entry under a client router.
    event.preventDefault();
    mainRef.current?.focus();
    mainRef.current?.scrollIntoView?.();
  };

  const toggle = () => {
    const next = !collapsed;
    setCollapsed(next);
    onSidebarCollapsedChange?.(next);
  };

  return (
    <div className="ks-shell" data-layout={layout} data-nav={showSide ? sideVariant : "tabbar"}>
      {/* biome-ignore lint/a11y/useValidAnchor: a real in-page link; the handler only moves focus without touching history */}
      <a className="ks-skiplink" href="#ks-main" onClick={skip}>
        Skip to content
      </a>
      {showSide ? (
        <SideNav
          variant={sideVariant}
          label={navLabel}
          brand={brand}
          items={items}
          activeId={activeId}
          renderLink={renderLink}
          dragRegion={dragRegion}
          collapse={
            layout === "sidebar" ? { collapsed, onToggle: toggle, controlsId: navId } : undefined
          }
        />
      ) : null}
      <div className="ks-body">
        {layout === "tabbar" || topBar ? (
          <header className="ks-topbar" data-tauri-drag-region={dragRegion ? "" : undefined}>
            {layout === "tabbar" ? <div className="ks-topbar__brand">{brand}</div> : null}
            {topBar ? <div className="ks-topbar__actions">{topBar}</div> : null}
          </header>
        ) : null}
        <Split
          start={
            <main id="ks-main" ref={mainRef} tabIndex={-1} className="ks-main">
              {children}
            </main>
          }
          end={secondary ? <aside aria-label={secondaryLabel}>{secondary}</aside> : undefined}
        />
      </div>
      {layout === "tabbar" ? (
        <TabBar label={navLabel} items={items} activeId={activeId} renderLink={renderLink} />
      ) : null}
    </div>
  );
}
