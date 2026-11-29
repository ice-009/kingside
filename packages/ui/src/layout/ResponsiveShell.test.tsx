import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { type ReactNode, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ResponsiveShell } from "./ResponsiveShell.tsx";
import { installMatchMedia } from "./test-matchmedia.ts";
import type { ShellNavItem } from "./types.tsx";

const items: ShellNavItem[] = [
  { id: "home", label: "Home", href: "/", icon: <i /> },
  { id: "review", label: "Review", href: "/review", icon: <i /> },
  { id: "database", label: "Database", href: "/database", icon: <i /> },
  { id: "openings", label: "Openings", href: "/openings", icon: <i />, overflow: true },
];

function Counter() {
  const [n, setN] = useState(0);
  return (
    <button type="button" onClick={() => setN(n + 1)}>
      count {n}
    </button>
  );
}

function shell(
  props: Partial<React.ComponentProps<typeof ResponsiveShell>> = {},
  body?: ReactNode,
) {
  return (
    <ResponsiveShell items={items} activeId="review" brand={<span>Kingside</span>} {...props}>
      {body ?? <h1>Page</h1>}
    </ResponsiveShell>
  );
}

let media: ReturnType<typeof installMatchMedia>;
beforeEach(() => {
  media = installMatchMedia(1440);
});
afterEach(cleanup);

const layoutOf = (container: HTMLElement) =>
  container.querySelector(".ks-shell")?.getAttribute("data-layout");

describe("layout selection", () => {
  it.each([
    [2560, "sidebar"],
    [1440, "sidebar"],
    [1200, "sidebar"],
    [1199, "rail"],
    [1024, "rail"],
    [768, "rail"],
    [767, "tabbar"],
    [320, "tabbar"],
  ])("a %ipx viewport gets the %s layout", (width, expected) => {
    media.setViewport(width);
    const { container } = render(shell());
    expect(layoutOf(container)).toBe(expected);
  });

  it("follows the viewport when it changes, as on rotation or a window resize", () => {
    media.setViewport(390);
    const { container } = render(shell());
    expect(layoutOf(container)).toBe("tabbar");
    media.setViewport(1024);
    expect(layoutOf(container)).toBe("rail");
    media.setViewport(1440);
    expect(layoutOf(container)).toBe("sidebar");
  });

  it("keeps page state when the layout changes (rotation must not reset the page)", () => {
    media.setViewport(390);
    render(shell({}, <Counter />));
    fireEvent.click(screen.getByRole("button", { name: "count 0" }));
    fireEvent.click(screen.getByRole("button", { name: "count 1" }));
    media.setViewport(1440);
    expect(screen.getByRole("button", { name: "count 2" })).toBeTruthy();
    media.setViewport(1024);
    expect(screen.getByRole("button", { name: "count 2" })).toBeTruthy();
  });

  it("lets a caller force a layout", () => {
    const { container } = render(shell({ layout: "tabbar" }));
    expect(layoutOf(container)).toBe("tabbar");
  });

  it("falls back to the phone layout where matchMedia does not exist", () => {
    // @ts-expect-error simulating an environment without matchMedia
    window.matchMedia = undefined;
    const { container } = render(shell());
    expect(layoutOf(container)).toBe("tabbar");
  });
});

describe("desktop sidebar", () => {
  it("shows every item with a visible label beside its icon", () => {
    const { container } = render(shell());
    const nav = screen.getByRole("navigation", { name: "Main" });
    expect(
      within(nav)
        .getAllByRole("link")
        .map((a) => a.textContent),
    ).toEqual(["Home", "Review", "Database", "Openings"]);
    expect(container.querySelector('.ks-sidenav[data-variant="sidebar"]')).toBeTruthy();
    expect(screen.queryByRole("button", { name: "More" })).toBeNull();
  });

  it("collapses into the rail shape and back, reporting the state", () => {
    const onChange = vi.fn();
    const { container } = render(shell({ onSidebarCollapsedChange: onChange }));
    const toggle = screen.getByRole("button", { name: "Collapse sidebar" });
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(toggle);
    expect(container.querySelector('.ks-sidenav[data-variant="rail"]')).toBeTruthy();
    const expand = screen.getByRole("button", { name: "Expand sidebar" });
    expect(expand.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(expand);
    expect(container.querySelector('.ks-sidenav[data-variant="sidebar"]')).toBeTruthy();
    expect(onChange.mock.calls).toEqual([[true], [false]]);
  });

  it("can start collapsed", () => {
    const { container } = render(shell({ defaultSidebarCollapsed: true }));
    expect(container.querySelector('.ks-sidenav[data-variant="rail"]')).toBeTruthy();
  });
});

describe("tablet rail", () => {
  beforeEach(() => media.setViewport(900));

  it("shows every item with icon and label, and no collapse toggle", () => {
    const { container } = render(shell());
    expect(container.querySelector('.ks-sidenav[data-variant="rail"]')).toBeTruthy();
    const nav = screen.getByRole("navigation", { name: "Main" });
    expect(within(nav).getAllByRole("link")).toHaveLength(4);
    expect(screen.queryByRole("button", { name: /sidebar/ })).toBeNull();
  });
});

describe("phone tab bar", () => {
  beforeEach(() => media.setViewport(390));

  it("shows the primary items plus More, and the brand in a top bar", () => {
    render(shell());
    const nav = screen.getByRole("navigation", { name: "Main" });
    expect(
      within(nav)
        .getAllByRole("link")
        .map((a) => a.textContent),
    ).toEqual(["Home", "Review", "Database"]);
    expect(within(nav).getByRole("button", { name: "More" })).toBeTruthy();
    expect(within(screen.getByRole("banner")).getByText("Kingside")).toBeTruthy();
  });

  it("has no More button when nothing overflows", () => {
    render(shell({ items: items.filter((i) => !i.overflow) }));
    expect(screen.queryByRole("button", { name: "More" })).toBeNull();
  });

  it("opens the More sheet as a dialog, moves focus into it and lists the overflow items", () => {
    render(shell());
    const more = screen.getByRole("button", { name: "More" });
    expect(more.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(more);
    const dialog = screen.getByRole("dialog", { name: "More" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(more.getAttribute("aria-expanded")).toBe("true");
    expect(within(dialog).getByRole("link", { name: "Openings" })).toBeTruthy();
    expect(document.activeElement).toBe(within(dialog).getByRole("link", { name: "Openings" }));
  });

  it("closes on Escape and returns focus to More", () => {
    render(shell());
    const more = screen.getByRole("button", { name: "More" });
    fireEvent.click(more);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(more);
  });

  it("closes from the Close button and from a backdrop click", () => {
    const { container } = render(shell());
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    fireEvent.click(container.querySelector(".ks-sheet-backdrop") as Element);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps Tab inside the open sheet, wrapping in both directions", () => {
    render(shell());
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    const dialog = screen.getByRole("dialog");
    const link = within(dialog).getByRole("link", { name: "Openings" });
    const close = within(dialog).getByRole("button", { name: "Close" });
    close.focus();
    fireEvent.keyDown(close, { key: "Tab" });
    expect(document.activeElement).toBe(link);
    fireEvent.keyDown(link, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(close);
  });

  it("ignores other keys inside the sheet", () => {
    render(shell());
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "a" });
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("closes the sheet when the route changes", () => {
    const { rerender } = render(shell());
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    rerender(shell({ activeId: "openings" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("marks More as current when an overflow page is active", () => {
    render(shell({ activeId: "openings" }));
    expect(screen.getByRole("button", { name: "More" }).getAttribute("data-active")).toBe("true");
  });
});

describe.each([1440, 900, 390])("landmarks and active state at %ipx", (width) => {
  beforeEach(() => media.setViewport(width));

  it("has one main, one named navigation and marks only the active item", () => {
    render(shell());
    expect(screen.getAllByRole("main")).toHaveLength(1);
    expect(screen.getAllByRole("navigation")).toHaveLength(1);
    const current = screen
      .getAllByRole("link")
      .filter((a) => a.getAttribute("aria-current") === "page");
    expect(current.map((a) => a.textContent)).toEqual(["Review"]);
  });

  it("moves the highlight when the active route changes", () => {
    const { rerender } = render(shell({ activeId: "home" }));
    expect(screen.getByRole("link", { name: "Home" }).getAttribute("aria-current")).toBe("page");
    rerender(shell({ activeId: "database" }));
    expect(screen.getByRole("link", { name: "Home" }).getAttribute("aria-current")).toBeNull();
    expect(screen.getByRole("link", { name: "Database" }).getAttribute("aria-current")).toBe(
      "page",
    );
  });

  it("marks nothing current when no item owns the route", () => {
    render(shell({ activeId: undefined }));
    expect(screen.queryAllByRole("link").some((a) => a.hasAttribute("aria-current"))).toBe(false);
  });
});

describe("keyboard", () => {
  it("puts the skip link first, then navigation, then the main region (DOM focus order)", () => {
    media.setViewport(1440);
    const { container } = render(shell());
    const order = [...container.querySelectorAll<HTMLElement>("a[href], button, [tabindex]")].map(
      (el) => el.id || el.textContent,
    );
    expect(order[0]).toBe("Skip to content");
    expect(order.slice(1, 5)).toEqual(["Home", "Review", "Database", "Openings"]);
    expect(order.at(-1)).toBe("ks-main");
  });

  it("places the tab bar after the content so focus order matches the visual order", () => {
    media.setViewport(390);
    render(shell());
    const main = screen.getByRole("main");
    const nav = screen.getByRole("navigation");
    expect(main.compareDocumentPosition(nav) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("moves focus to main without changing the URL when the skip link is used", () => {
    render(shell());
    const before = window.location.href;
    const skip = screen.getByRole("link", { name: "Skip to content" });
    fireEvent.click(skip);
    expect(document.activeElement).toBe(screen.getByRole("main"));
    expect(window.location.href).toBe(before);
  });

  it("lets the sidebar toggle be operated from the keyboard", () => {
    render(shell());
    const toggle = screen.getByRole("button", { name: "Collapse sidebar" });
    toggle.focus();
    expect(document.activeElement).toBe(toggle);
    // A native button turns Enter/Space into click; jsdom-like envs only simulate the click.
    fireEvent.click(toggle);
    expect(screen.getByRole("button", { name: "Expand sidebar" })).toBeTruthy();
  });
});

describe("slots", () => {
  it("renders the secondary panel as a labelled complementary landmark", () => {
    render(shell({ secondary: <p>Moves</p>, secondaryLabel: "Move list" }));
    const aside = screen.getByRole("complementary", { name: "Move list" });
    expect(within(aside).getByText("Moves")).toBeTruthy();
  });

  it("renders no complementary landmark without a secondary panel", () => {
    render(shell());
    expect(screen.queryByRole("complementary")).toBeNull();
  });

  it("renders the top-bar slot on every layout", () => {
    media.setViewport(1440);
    render(shell({ topBar: <button type="button">Search</button> }));
    expect(within(screen.getByRole("banner")).getByRole("button", { name: "Search" })).toBeTruthy();
  });

  it("marks the title area as the Tauri drag region only when asked", () => {
    media.setViewport(390);
    const { container, rerender } = render(shell());
    expect(container.querySelector("[data-tauri-drag-region]")).toBeNull();
    rerender(shell({ dragRegion: true }));
    expect(container.querySelector("header[data-tauri-drag-region]")).toBeTruthy();
  });

  it("marks the sidebar brand as the drag region on desktop", () => {
    const { container } = render(shell({ dragRegion: true }));
    expect(container.querySelector(".ks-sidenav__brand[data-tauri-drag-region]")).toBeTruthy();
  });

  it("uses a custom link renderer", () => {
    render(
      shell({
        renderLink: (item, props) => (
          <a data-custom="yes" href={`#${item.id}`} {...props}>
            {props.children}
          </a>
        ),
      }),
    );
    expect(screen.getAllByRole("link", { name: "Home" })[0]?.getAttribute("data-custom")).toBe(
      "yes",
    );
  });
});
