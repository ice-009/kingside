import type { ReactNode } from "react";
import { CollapseIcon } from "./icons.tsx";
import type { RenderShellLink, ShellNavItem } from "./types.tsx";

interface SideNavProps {
  /** "sidebar" draws icon beside label; "rail" stacks a small label under the icon. */
  variant: "sidebar" | "rail";
  label: string;
  brand: ReactNode;
  items: readonly ShellNavItem[];
  activeId: string | undefined;
  renderLink: RenderShellLink;
  dragRegion: boolean;
  /** Only the sidebar can collapse (into the rail shape). */
  collapse?: { collapsed: boolean; onToggle: () => void; controlsId: string } | undefined;
}

/** Desktop sidebar and tablet rail: one list, two shapes, same landmarks and focus order. */
export function SideNav({
  variant,
  label,
  brand,
  items,
  activeId,
  renderLink,
  dragRegion,
  collapse,
}: SideNavProps) {
  return (
    <div className="ks-sidenav" data-variant={variant}>
      <div className="ks-sidenav__brand" data-tauri-drag-region={dragRegion ? "" : undefined}>
        {brand}
      </div>
      <nav aria-label={label} id={collapse?.controlsId}>
        <ul className="ks-navlist">
          {items.map((item) => (
            <li key={item.id}>
              {renderLink(item, {
                className: "ks-navlink",
                "aria-current": item.id === activeId ? "page" : undefined,
                children: (
                  <>
                    {item.icon}
                    <span className="ks-navlink__label">{item.label}</span>
                  </>
                ),
              })}
            </li>
          ))}
        </ul>
      </nav>
      {collapse ? (
        <button
          type="button"
          className="ks-iconbutton ks-sidenav__toggle"
          aria-expanded={!collapse.collapsed}
          aria-controls={collapse.controlsId}
          onClick={collapse.onToggle}
        >
          <CollapseIcon collapsed={collapse.collapsed} />
          <span className="ks-visually-hidden">
            {collapse.collapsed ? "Expand sidebar" : "Collapse sidebar"}
          </span>
        </button>
      ) : null}
    </div>
  );
}
