import { cleanup, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { routes } from "./router.tsx";
import { shellRoute } from "./shell/AppShell.tsx";

afterEach(cleanup);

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

  it("keeps the nav visible on every page", async () => {
    renderAt("/review");
    await screen.findByRole("heading", { name: "Game review" });
    const nav = screen.getByRole("navigation", { name: "Main" });
    expect(nav.querySelectorAll("a")).toHaveLength(4);
    expect(screen.getByRole("link", { name: "Review" }).getAttribute("aria-current")).toBe("page");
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
