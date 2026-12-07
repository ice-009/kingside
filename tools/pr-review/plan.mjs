import { readFile } from "node:fs/promises";
import MarkdownIt from "markdown-it";

const md = new MarkdownIt({ html: false });
const localLinks = new Map([
  ["./README.md", "/"],
  ["../../CONTRIBUTING.md", "https://github.com/ice-009/kingside/blob/main/CONTRIBUTING.md"],
]);
md.renderer.rules.link_open = (tokens, idx, options, env, renderer) => {
  const token = tokens[idx];
  const href = token.attrGet("href");
  if (localLinks.has(href)) token.attrSet("href", localLinks.get(href));
  return renderer.renderToken(tokens, idx, options);
};

export async function renderPlan() {
  const source = await readFile(new URL("./PRODUCT_PLAN.md", import.meta.url), "utf8");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>Product plan · Kingside Review</title>
<style>
:root{color:#203328;background:#f8f9f5;font:16px/1.6 system-ui,sans-serif}
body{max-width:54rem;margin:auto;padding:2rem clamp(1rem,4vw,3rem) 5rem}
h1,h2{font-family:Georgia,serif;line-height:1.2}h1{font-size:clamp(2rem,5vw,3rem)}
h2{margin-top:2.4rem}a{color:#28623e}code,pre{overflow-wrap:anywhere}
pre,table{display:block;max-width:100%;overflow:auto}pre{background:#e9eee6;padding:1rem}
table{border-collapse:collapse}th,td{text-align:left;vertical-align:top;padding:.6rem;border-bottom:1px solid #cdd8cd}
</style></head><body><a href="/">← Review workspace</a><main>${md.render(source)}</main></body></html>`;
}
