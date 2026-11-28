import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router/dom";
import { parseEnv } from "./env.ts";
import { createAppRouter } from "./router.tsx";
import "./styles.css";

// Fail at startup, not on the first API call, if the build is misconfigured.
parseEnv(import.meta.env);

const container = document.getElementById("root");
if (!container) throw new Error("Missing #root element");

createRoot(container).render(
  <StrictMode>
    <RouterProvider router={createAppRouter()} />
  </StrictMode>,
);
