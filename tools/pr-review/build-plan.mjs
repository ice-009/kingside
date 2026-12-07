import { mkdir, writeFile } from "node:fs/promises";
import { renderPlan } from "./plan.mjs";

const directory = new URL("./dist/dev/plan/", import.meta.url);
await mkdir(directory, { recursive: true });
await writeFile(new URL("index.html", directory), await renderPlan());
