import { expect, test } from "./fixtures.ts";

// Threaded Stockfish WASM needs SharedArrayBuffer, which browsers only allow when the page
// is cross-origin isolated. See docs/learn/0010 and apps/web/headers.ts.
test("the preview server sends COOP and COEP, so the page is cross-origin isolated", async ({
  page,
}) => {
  const response = await page.goto("/");
  expect(response?.headers()["cross-origin-opener-policy"]).toBe("same-origin");
  expect(response?.headers()["cross-origin-embedder-policy"]).toBe("require-corp");
  expect(await page.evaluate(() => self.crossOriginIsolated)).toBe(true);
});

test("SharedArrayBuffer is constructible (the actual capability the engine needs)", async ({
  page,
}) => {
  await page.goto("/");
  const bytes = await page.evaluate(() => new SharedArrayBuffer(8).byteLength);
  expect(bytes).toBe(8);
});
