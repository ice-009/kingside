// Writes src/tokens.css and src/board-tokens.css from the TypeScript token source.
// Run with `pnpm --filter @kingside/ui generate:tokens`; a test fails if the committed
// files drift from what this would write.
import { writeFileSync } from "node:fs";
import { generateBoardTokensCss, generateTokensCss } from "../src/tokens/css.ts";

const out = (name: string) => new URL(`../src/${name}`, import.meta.url);
writeFileSync(out("tokens.css"), generateTokensCss());
writeFileSync(out("board-tokens.css"), generateBoardTokensCss());
console.log("Wrote src/tokens.css and src/board-tokens.css");
