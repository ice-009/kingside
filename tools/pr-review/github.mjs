import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

import { importPr as importWithRequest } from "./import-pr.mjs";

async function api(endpoint) {
  try {
    const { stdout } = await run("gh", ["api", "--hostname", "github.com", endpoint], {
      maxBuffer: 32 * 1024 * 1024,
      timeout: 30000,
    });
    return JSON.parse(stdout);
  } catch {
    throw Error(
      "GitHub could not return this pull request. Check the URL and your gh login, then try again.",
    );
  }
}

export function importPr(url, samples) {
  return importWithRequest(url, samples, api);
}
