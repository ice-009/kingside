import { screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

// "react-router/dom" is a second entry point that, under Node's module loader,
// gets its own copy of react-router's contexts, so its RouterProvider can't see
// routes built with "react-router". Vite's browser build merges them; in this
// test we point it at the main entry to get the same single instance.
vi.mock("react-router/dom", async () => ({
  RouterProvider: (await import("react-router")).RouterProvider,
}));

it("mounts the app into #root and renders the current route", async () => {
  // main.tsx calls createRoot directly, outside React Testing Library's act().
  // RTL turns act-environment on globally, which would park the first render
  // forever, so switch it off for this one test.
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
  document.body.innerHTML = '<div id="root"></div>';
  window.history.pushState({}, "", "/openings");
  await import("./main.tsx");
  expect(await screen.findByRole("heading", { level: 1, name: "Openings" })).toBeTruthy();
});
