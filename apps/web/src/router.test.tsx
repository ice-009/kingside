import { cleanup, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { routes } from "./router.tsx";
import { shellRoute } from "./shell/AppShell.tsx";

// A phone-width viewport: matchMedia answers `(min-width: Nem)` against 390px.
beforeEach(() => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: Number(/([\d.]+)em/.exec(query)?.[1] ?? Number.POSITIVE_INFINITY) * 16 <= 390,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderAt(path: string, tree = routes) {
  render(<RouterProvider router={createMemoryRouter(tree, { initialEntries: [path] })} />);
}

describe("routes", () => {
  it.each([
    ["/", "Home"],
    ["/review", "Game review"],
    ["/database", "Database"],
    ["/openings", "Openings"],
    ["/players/magnus", "Player magnus"],
    ["/games/42", "Game 42"],
  ])("%s renders its placeholder page", async (path, heading) => {
    renderAt(path);
    expect(await screen.findByRole("heading", { level: 1, name: heading })).toBeTruthy();
    expect(screen.getByText(/This page is built by/)).toBeTruthy();
  });

  it("renders the 404 page for an unknown route", async () => {
    renderAt("/no/such/page");
    expect(await screen.findByRole("heading", { name: "Page not found" })).toBeTruthy();
  });

  it("keeps the nav visible on every page, with the current page marked", async () => {
    renderAt("/review");
    await screen.findByRole("heading", { name: "Game review" });
    const nav = screen.getByRole("navigation", { name: "Main" });
    // at a phone width the shell shows the tab bar: Openings is behind "More".
    expect(nav.querySelectorAll("a")).toHaveLength(3);
    expect(screen.getByRole("link", { name: "Review" }).getAttribute("aria-current")).toBe("page");
  });

  it.each([
    ["/", "Home"],
    ["/database", "Database"],
    ["/games/42", "Database"],
    ["/players/magnus", "Database"],
  ])("%s highlights %s", async (path, label) => {
    renderAt(path);
    await screen.findByRole("heading", { level: 1 });
    const current = screen
      .getAllByRole("link")
      .filter((a) => a.getAttribute("aria-current") === "page");
    expect(current.map((a) => a.textContent)).toEqual([label]);
  });

  it("highlights nothing on the 404 page", async () => {
    renderAt("/no/such/page");
    await screen.findByRole("heading", { name: "Page not found" });
    expect(screen.queryAllByRole("link").some((a) => a.hasAttribute("aria-current"))).toBe(false);
  });

  it("reaches Openings through More on a phone", async () => {
    renderAt("/openings");
    await screen.findByRole("heading", { level: 1, name: "Openings" });
    expect(screen.getByRole("button", { name: "More" }).getAttribute("data-active")).toBe("true");
  });

  it("renders the error boundary when a loader throws, keeping the shell", async () => {
    renderAt("/boom", [
      {
        ...shellRoute,
        children: [
          {
            path: "boom",
            loader: () => {
              throw new Error("loader exploded");
            },
            Component: () => null,
          },
        ],
      },
    ]);
    expect(await screen.findByText("loader exploded")).toBeTruthy();
    expect(screen.getByRole("alert")).toBeTruthy();
  });

  it("renders the error boundary for a thrown Response", async () => {
    renderAt("/missing", [
      {
        ...shellRoute,
        children: [
          {
            path: "missing",
            loader: () => {
              throw new Response("nope", { status: 404, statusText: "Not Found" });
            },
            Component: () => null,
          },
        ],
      },
    ]);
    expect(await screen.findByText("404 Not Found")).toBeTruthy();
  });

  it("renders the error boundary for a non-Error throw", async () => {
    renderAt("/odd", [
      {
        ...shellRoute,
        children: [
          {
            path: "odd",
            loader: () => {
              throw "a string";
            },
            Component: () => null,
          },
        ],
      },
    ]);
    expect(await screen.findByText("Unknown error")).toBeTruthy();
  });
});

describe("developer routes", () => {
  it("links the developer review page to the companion and its plan", async () => {
    renderAt("/dev/pr-review");
    expect(
      (await screen.findByRole("link", { name: "Open review workspace" })).getAttribute("href"),
    ).toBe("http://127.0.0.1:4173/");
    expect(screen.getByRole("link", { name: /distribution plan/ }).getAttribute("href")).toBe(
      "http://127.0.0.1:4173/dev/plan",
    );
  });

  it("serves the Board demo page in dev builds", async () => {
    renderAt("/dev/board");
    expect(await screen.findByRole("heading", { level: 1, name: "Board (dev)" })).toBeTruthy();
    // one full board plus 100 mini boards, each a labelled image
    expect(screen.getAllByRole("img", { name: /Chess/ })).toHaveLength(101);
  });
});
