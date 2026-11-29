import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { MoreIcon } from "./icons.tsx";
import type { RenderShellLink, ShellNavItem } from "./types.tsx";

interface TabBarProps {
  label: string;
  items: readonly ShellNavItem[];
  activeId: string | undefined;
  renderLink: RenderShellLink;
}

const FOCUSABLE = "a[href], button:not([disabled])";

/** Phone bottom tab bar. Items marked `overflow` live in the "More" sheet. */
export function TabBar({ label, items, activeId, renderLink }: TabBarProps) {
  const primary = items.filter((item) => !item.overflow);
  const overflow = items.filter((item) => item.overflow);
  const [open, setOpen] = useState(false);
  const moreRef = useRef<HTMLButtonElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const sheetId = useId();
  const titleId = useId();

  // Moving to another page (including via browser Back) closes the sheet.
  // biome-ignore lint/correctness/useExhaustiveDependencies: activeId is the trigger, not a value read inside
  useEffect(() => setOpen(false), [activeId]);

  // Focus management: into the sheet on open, back to "More" on close.
  useEffect(() => {
    if (!open) return;
    const trigger = moreRef.current;
    sheetRef.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus();
    return () => trigger?.focus();
  }, [open]);

  const onSheetKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      setOpen(false);
      return;
    }
    if (event.key !== "Tab") return;
    // aria-modal is a promise to assistive tech; this keeps Tab inside the dialog to match.
    const nodes = sheetRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE);
    const first = nodes?.[0];
    const last = nodes?.[nodes.length - 1];
    if (!first || !last) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const link = (item: ShellNavItem, sheet: boolean) =>
    renderLink(item, {
      className: sheet ? "ks-navlink ks-navlink--sheet" : "ks-navlink ks-navlink--tab",
      "aria-current": item.id === activeId ? "page" : undefined,
      children: (
        <>
          {item.icon}
          <span className="ks-navlink__label">{item.label}</span>
        </>
      ),
    });

  const moreActive = overflow.some((item) => item.id === activeId);

  return (
    <>
      <nav aria-label={label} className="ks-tabbar">
        <ul className="ks-navlist">
          {primary.map((item) => (
            <li key={item.id}>{link(item, false)}</li>
          ))}
          {overflow.length > 0 ? (
            <li>
              <button
                ref={moreRef}
                type="button"
                className="ks-navlink ks-navlink--tab"
                data-active={moreActive ? "true" : undefined}
                aria-haspopup="dialog"
                aria-expanded={open}
                aria-controls={open ? sheetId : undefined}
                onClick={() => setOpen((value) => !value)}
              >
                <MoreIcon />
                <span className="ks-navlink__label">More</span>
              </button>
            </li>
          ) : null}
        </ul>
      </nav>
      {open ? (
        <div className="ks-sheet-layer">
          {/* Pointer-only convenience; keyboard and screen reader users have Escape and the Close button. */}
          <div className="ks-sheet-backdrop" aria-hidden="true" onClick={() => setOpen(false)} />
          <div
            ref={sheetRef}
            id={sheetId}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className="ks-sheet"
            onKeyDown={onSheetKeyDown}
          >
            <h2 id={titleId} className="ks-sheet__title">
              More
            </h2>
            <ul className="ks-navlist ks-navlist--sheet">
              {overflow.map((item) => (
                <li key={item.id}>{link(item, true)}</li>
              ))}
            </ul>
            <button type="button" className="ks-sheet__close" onClick={() => setOpen(false)}>
              Close
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}
