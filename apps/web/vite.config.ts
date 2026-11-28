import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { crossOriginIsolationHeaders } from "./headers.ts";

export default defineConfig({
  plugins: [react()],
  resolve: { tsconfigPaths: true },
  server: { headers: crossOriginIsolationHeaders },
  preview: { headers: crossOriginIsolationHeaders },
  build: { outDir: "dist", sourcemap: true },
});
