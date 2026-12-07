import { createBrowserRouter, type RouteObject } from "react-router";
import { shellRoute } from "./shell/AppShell.tsx";

// Every page is `lazy`: its module is only fetched when the URL matches, so the
// first load ships the shell and one route instead of the whole app.
export const routes: RouteObject[] = [
  {
    ...shellRoute,
    children: [
      { index: true, lazy: () => import("./routes/home.tsx") },
      { path: "review", lazy: () => import("./routes/review.tsx") },
      { path: "database", lazy: () => import("./routes/database.tsx") },
      { path: "openings", lazy: () => import("./routes/openings.tsx") },
      { path: "players/:id", lazy: () => import("./routes/player.tsx") },
      { path: "games/:id", lazy: () => import("./routes/game.tsx") },
      // Developer pages exist only in dev builds; the bundler drops this branch in production.
      ...(import.meta.env.DEV
        ? [
            { path: "dev/board", lazy: () => import("./routes/dev-board.tsx") },
            { path: "dev/pr-review", lazy: () => import("./routes/dev-pr-review.tsx") },
          ]
        : []),
      { path: "*", lazy: () => import("./routes/not-found.tsx") },
    ],
  },
];

export const createAppRouter = () => createBrowserRouter(routes);
