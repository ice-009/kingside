import { mkdir, readFile } from "node:fs/promises";
import http from "node:http";
import { homedir } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { importPr } from "./github.mjs";
import { renderPlan } from "./plan.mjs";
import { openStore } from "./store.mjs";

const root = fileURLToPath(new URL(".", import.meta.url));
const data = process.env.REVIEW_DATA_DIR || join(homedir(), ".local/share/kingside-pr-review");
await mkdir(data, { recursive: true, mode: 0o700 });
const store = openStore(join(data, "reviews.sqlite"));
const samples = await Promise.all(
  [386, 393].map(async (n) =>
    JSON.parse(await readFile(join(root, "samples", n + ".json"), "utf8")),
  ),
);
for (const sample of samples.toReversed()) store.add(sample);
const port = Number(process.env.PORT || 4173);
const dev = process.argv.includes("--dev")
  ? await (await import("vite")).createServer({
      root,
      server: { middlewareMode: true, hmr: false },
      appType: "spa",
    })
  : null;
function json(res, status, value) {
  res
    .writeHead(status, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    })
    .end(JSON.stringify(value));
}
async function body(req) {
  req.setEncoding("utf8");
  let text = "";
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 20000) throw Error("Request is too large.");
  }
  return JSON.parse(text);
}
const server = http.createServer(async (req, res) => {
  try {
    const host = req.headers.host;
    if (!["localhost:" + port, "127.0.0.1:" + port].includes(host))
      return json(res, 403, { error: "Local connections only." });
    const url = new URL(req.url, "http://" + host);
    if (
      req.method === "POST" &&
      ((req.headers.origin && req.headers.origin !== url.origin) ||
        req.headers["content-type"] !== "application/json")
    ) {
      return json(res, 403, { error: "Send JSON from the local workspace." });
    }
    if (url.pathname === "/api/reviews" && req.method === "GET")
      return json(res, 200, store.list());
    if (url.pathname === "/api/review" && req.method === "GET") {
      const review = store.read(url.searchParams.get("id") || "");
      return json(res, review ? 200 : 404, review || { error: "Revision unavailable." });
    }
    if (url.pathname === "/api/import" && req.method === "POST") {
      const { url: link } = await body(req);
      return json(res, 200, { id: store.add(await importPr(link, samples)) });
    }
    if (url.pathname === "/api/decision" && req.method === "POST") {
      const { id, question, outcome, note } = await body(req);
      store.decide(id, question, outcome, note);
      return json(res, 200, { ok: true });
    }
    if (url.pathname.startsWith("/api/") || req.method !== "GET")
      return json(res, 404, { error: "Unknown endpoint." });
    if (url.pathname === "/dev/plan" || url.pathname === "/dev/plan/") {
      const html = await renderPlan();
      res
        .writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" })
        .end(html);
      return;
    }
    if (dev) return dev.middlewares(req, res);
    const dist = resolve(root, "dist");
    const path = resolve(
      dist,
      "." + (url.pathname === "/" ? "/index.html" : decodeURIComponent(url.pathname)),
    );
    if (!path.startsWith(dist + sep)) return json(res, 404, { error: "Unknown file." });
    const content = await readFile(path);
    const mime = {
      ".js": "text/javascript",
      ".html": "text/html",
      ".css": "text/css",
    };
    res
      .writeHead(200, {
        "Content-Type": mime[extname(path)] || "application/octet-stream",
      })
      .end(content);
  } catch (e) {
    json(res, e.code === "ENOENT" ? 404 : 400, {
      error: e.code === "ENOENT" ? "Build the client with npm run build." : e.message,
    });
  }
});
server.listen(port, "127.0.0.1", () => console.log("Kingside Review at http://127.0.0.1:" + port));
