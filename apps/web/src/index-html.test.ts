import { readFileSync } from "node:fs";
import { join } from "node:path";
import { themeInitScript } from "@kingside/ui";
import { expect, it } from "vitest";

// index.html carries a literal copy of the script (it must be inline and synchronous, and
// a hash-based CSP needs stable bytes). This is what stops the copy drifting from the export.
it("index.html inlines themeInitScript verbatim, before the app bundle", () => {
  const html = readFileSync(join(import.meta.dirname, "..", "index.html"), "utf8");
  const inline = html.indexOf(`<script>${themeInitScript}</script>`);
  expect(inline).toBeGreaterThan(-1);
  expect(inline).toBeLessThan(html.indexOf('type="module"'));
});
