// PGN parser: tokens (lexer.ts) to `Game` trees (tree/). Three layers, each testable alone:
//   1. PgnLexer   text chunks -> tokens                       (lexer.ts)
//   2. PgnReader  tokens -> one token list per game           (here; the unit #106 streams)
//   3. buildGame  token list -> Game, by recursive descent    (here; nested variations = recursion)
// Errors are values: a bad game never throws and never stops the next game from being read.
import { parseFen } from "../fen.ts";
import { parseSan } from "../notation.ts";
import type { Position } from "../position.ts";
import { err, ok, type Result } from "../result.ts";
import {
  addMove,
  addNag,
  createGame,
  type EditResult,
  type Game,
  type GameResult,
  nodeAt,
  type Path,
  setClock,
  setComment,
  setEval,
  setResult,
  setShapes,
} from "../tree/index.ts";
import { parseCommentCommands } from "./commands.ts";
import { PgnLexer, type PgnToken } from "./lexer.ts";

export const PGN_ERROR_CODES = [
  "invalid-san",
  "illegal-move",
  "ambiguous-move",
  "invalid-fen",
  "unsupported-variant",
  "invalid-tag",
  "duplicate-tag",
  "unterminated-comment",
  "unexpected-token",
  "unbalanced-variation",
  "variation-without-move",
  "variation-too-deep",
  "invalid-nag",
  "invalid-command",
  "result-mismatch",
  "missing-result",
  "edit-failed",
] as const;
export type PgnErrorCode = (typeof PGN_ERROR_CODES)[number];

/**
 * A problem found while reading one game. `severity: "error"` means content was lost or the game
 * is unusable; `"warning"` means everything was kept (a recoverable oddity such as a missing result).
 */
export interface PgnError {
  readonly code: PgnErrorCode;
  readonly severity: "error" | "warning";
  readonly message: string;
  /** 1-based position of the offending token in the input. */
  readonly line: number;
  readonly column: number;
  /** 0-based index of the game in the input. */
  readonly gameIndex: number;
}

export interface PgnOptions {
  /**
   * What a bad move does. "partial" (default): keep the game up to the bad move (a bad move in a
   * variation only drops that variation) and report an error diagnostic. "strict": the whole game
   * becomes an `err` result.
   */
  readonly onBadMove?: "partial" | "strict";
  /** Deepest variation nesting accepted; deeper input ends the game (protects the call stack). Default 128. */
  readonly maxVariationDepth?: number;
}

export interface ParsedGame {
  readonly index: number;
  readonly result: Result<Game, PgnError>;
  /** Warnings and recovered errors of this game (an `err` result's own error is not repeated here). */
  readonly diagnostics: readonly PgnError[];
}

export interface PgnParseOutput {
  readonly games: Result<Game, PgnError>[];
  /** Every diagnostic of every game, in input order; `gameIndex` says which game. */
  readonly diagnostics: PgnError[];
}

const NAG_BY_SUFFIX: Readonly<Record<string, number>> = {
  "!": 1,
  "?": 2,
  "!!": 3,
  "??": 4,
  "!?": 5,
  "?!": 6,
};
// Evaluation symbols some exporters write as plain text instead of $n.
const NAG_BY_SYMBOL: Readonly<Record<string, number>> = {
  "=": 10,
  "+=": 14,
  "=+": 15,
  "+/=": 14,
  "=/+": 15,
  "+/-": 16,
  "-/+": 17,
  "+-": 18,
  "-+": 19,
  "±": 16,
  "∓": 17,
};

const STANDARD_VARIANTS = new Set([
  "",
  "standard",
  "chess",
  "from position",
  "chess960",
  "fischerandom",
  "fischer random",
  "chess 960",
  "freestyle",
]);

// ---------------------------------------------------------------------------------------------
// Layer 2: splitting a token stream into games
// ---------------------------------------------------------------------------------------------

/**
 * Pull-based game reader. Feed it text chunks of any size; `nextGame()` returns each game as soon as
 * the next game starts (or `finish()` was called) and `null` when nothing is ready. This is the
 * seam #106 builds on: it only needs to feed file chunks and drain `nextGame()`.
 *
 * Game boundaries: a tag pair after movetext started starts a new game; so does a move after a
 * result token (files that concatenate games without headers).
 */
export class PgnReader {
  private readonly lexer = new PgnLexer();
  private readonly options: PgnOptions;
  private tokens: PgnToken[] = [];
  private state: "tags" | "moves" | "done" = "tags";
  private index = 0;
  private ready: ParsedGame[] = [];

  constructor(options: PgnOptions = {}) {
    this.options = options;
  }

  feed(chunk: string): void {
    this.lexer.feed(chunk);
    this.pump();
  }

  finish(): void {
    this.lexer.end();
    this.pump();
    this.flush();
  }

  /** The next finished game, or null if none is ready yet. */
  nextGame(): ParsedGame | null {
    return this.ready.shift() ?? null;
  }

  private pump(): void {
    for (let t = this.lexer.next(); t !== null; t = this.lexer.next()) this.accept(t);
  }

  private accept(t: PgnToken): void {
    switch (t.kind) {
      case "tag":
        if (this.state !== "tags") this.flush();
        break;
      case "comment":
      case "junk":
        break;
      case "result":
        if (this.state === "done") this.flush();
        this.state = "done";
        this.tokens.push(t);
        return;
      default:
        if (this.state === "done") this.flush();
        this.state = "moves";
    }
    this.tokens.push(t);
  }

  private flush(): void {
    const tokens = this.tokens;
    this.tokens = [];
    this.state = "tags";
    // Comments and junk alone are not a game.
    if (!tokens.some((t) => t.kind !== "comment" && t.kind !== "junk")) return;
    this.ready.push(buildGame(tokens, this.index++, this.options));
  }
}

// TextDecoder exists in every target runtime (browsers, workers, Hermes, Node) but not in the
// "es2024" lib this package compiles against, so declare the part used here.
declare const TextDecoder: new (
  label: string,
  options?: { fatal?: boolean },
) => { decode(bytes: Uint8Array): string };

/** Decodes bytes as UTF-8 and falls back to Windows-1252 (the usual "Latin-1" of old PGN files). */
export function decodePgn(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** Parses every game in `input` (text, or bytes decoded by `decodePgn`). Never throws. */
export function parsePgn(input: string | Uint8Array, options: PgnOptions = {}): PgnParseOutput {
  const reader = new PgnReader(options);
  reader.feed(typeof input === "string" ? input : decodePgn(input));
  reader.finish();
  const games: Result<Game, PgnError>[] = [];
  const diagnostics: PgnError[] = [];
  for (let g = reader.nextGame(); g !== null; g = reader.nextGame()) {
    games.push(g.result);
    diagnostics.push(...g.diagnostics);
  }
  return { games, diagnostics };
}

// ---------------------------------------------------------------------------------------------
// Layer 3: one game's tokens to a tree
// ---------------------------------------------------------------------------------------------

interface Ctx {
  readonly tokens: readonly PgnToken[];
  readonly gameIndex: number;
  readonly options: PgnOptions;
  readonly maxDepth: number;
  readonly diagnostics: PgnError[];
  game: Game;
  i: number;
  result: GameResult | null;
  /** Set when the game must be abandoned (strict mode). */
  fatal: PgnError | null;
}

type LineEnd = "close" | "eof" | "stop";

function diag(
  ctx: Ctx,
  at: { line: number; column: number },
  code: PgnErrorCode,
  severity: "error" | "warning",
  message: string,
): PgnError {
  const e: PgnError = {
    code,
    severity,
    message,
    line: at.line,
    column: at.column,
    gameIndex: ctx.gameIndex,
  };
  ctx.diagnostics.push(e);
  return e;
}

/** Applies an edit; on failure records a diagnostic and keeps the old game. */
function apply(ctx: Ctx, at: { line: number; column: number }, r: EditResult): Path | null {
  if (r.ok) {
    ctx.game = r.value.game;
    return r.value.path;
  }
  diag(ctx, at, "edit-failed", "error", r.error.message);
  return null;
}

function buildGame(
  tokens: readonly PgnToken[],
  gameIndex: number,
  options: PgnOptions,
): ParsedGame {
  const diagnostics: PgnError[] = [];
  const first = tokens[0] as PgnToken;
  const fail = (e: PgnError): ParsedGame => ({ index: gameIndex, result: err(e), diagnostics });
  const ctx: Ctx = {
    tokens,
    gameIndex,
    options,
    maxDepth: options.maxVariationDepth ?? 128,
    diagnostics,
    game: createGame(),
    i: 0,
    result: null,
    fatal: null,
  };

  // Header section: every tag token (the reader guarantees none follow movetext).
  const headers: Record<string, string> = {};
  const headerAt: Record<string, PgnToken> = {};
  for (const t of tokens) {
    if (t.kind !== "tag") continue;
    if (t.name in headers) {
      diag(
        ctx,
        t,
        "duplicate-tag",
        "warning",
        `duplicate tag "${t.name}": the first value is kept`,
      );
      continue;
    }
    headers[t.name] = t.value;
    headerAt[t.name] = t;
  }

  // Starting position: [FEN] decides, whether or not [SetUp "1"] says so (Lichess omits SetUp).
  const variant = (headers["Variant"] ?? "").trim().toLowerCase();
  const variantAt = headerAt["Variant"] ?? first;
  if (!STANDARD_VARIANTS.has(variant)) {
    return fail(
      diag(
        ctx,
        variantAt,
        "unsupported-variant",
        "error",
        `unsupported variant "${headers["Variant"]}"`,
      ),
    );
  }
  let start: Position | undefined;
  const fen = headers["FEN"];
  if (fen !== undefined) {
    const parsed = parseFen(fen);
    if (!parsed.ok) {
      const at = headerAt["FEN"] as PgnToken;
      return fail(diag(ctx, at, "invalid-fen", "error", `invalid FEN: ${parsed.error.message}`));
    }
    start = parsed.value;
    if (headers["SetUp"] === "0") {
      diag(
        ctx,
        headerAt["FEN"] as PgnToken,
        "invalid-tag",
        "warning",
        'FEN given but SetUp is "0"; the FEN is used',
      );
    }
  } else if (
    variant.startsWith("chess960") ||
    variant.startsWith("chess 960") ||
    variant.startsWith("fischer")
  ) {
    diag(
      ctx,
      variantAt,
      "invalid-tag",
      "warning",
      "Chess960 game without a FEN: assuming the standard start",
    );
  }
  ctx.game = createGame({ ...(start === undefined ? {} : { position: start }), headers });
  if (fen === undefined && headers["SetUp"] === "1") {
    diag(
      ctx,
      headerAt["SetUp"] as PgnToken,
      "invalid-tag",
      "warning",
      'SetUp "1" without a FEN tag',
    );
  }

  const end = line(ctx, "", 0);
  if (ctx.fatal !== null) return fail(ctx.fatal);
  if (end === "stop") skipToResult(ctx);
  finishResult(ctx, first);
  return { index: gameIndex, result: ok(ctx.game), diagnostics };
}

function finishResult(ctx: Ctx, first: { line: number; column: number }): void {
  const header = ctx.game.headers["Result"];
  const fromHeader: GameResult | null =
    header === "1-0" || header === "0-1" || header === "1/2-1/2" || header === "*" ? header : null;
  let result: GameResult = ctx.result ?? fromHeader ?? "*";
  if (ctx.result !== null && header !== undefined && fromHeader !== ctx.result) {
    diag(
      ctx,
      first,
      "result-mismatch",
      "warning",
      `Result tag "${header}" differs from the game result "${ctx.result}"; using the game result`,
    );
  } else if (ctx.result === null && ctx.game.root.children.length > 0) {
    diag(
      ctx,
      first,
      "missing-result",
      "warning",
      `no result at the end of the moves; using ${fromHeader === null ? "*" : `the Result tag (${fromHeader})`}`,
    );
  }
  if (ctx.result === null && fromHeader === null) result = "*";
  apply(ctx, first, setResult(ctx.game, result));
}

/** After an abandoned mainline, still look for the game result: the first result token left. */
function skipToResult(ctx: Ctx): void {
  for (; ctx.i < ctx.tokens.length; ctx.i++) {
    const t = ctx.tokens[ctx.i] as PgnToken;
    if (t.kind === "result") {
      ctx.result = t.value;
      return;
    }
  }
}

/** Skips the rest of a variation whose opening "(" is already consumed, including nested ones. */
function skipVariation(ctx: Ctx): void {
  let depth = 1;
  while (ctx.i < ctx.tokens.length) {
    const t = ctx.tokens[ctx.i++] as PgnToken;
    if (t.kind === "open") depth++;
    else if (t.kind === "close" && --depth === 0) return;
  }
}

/**
 * Reads one line of play: the mainline (depth 0) or the body of a `( ... )`. `start` is the node the
 * first move is played from. A variation `(` is an alternative to the move just played, so it is
 * read as a line starting from that move's parent: that is `prev`.
 */
function line(ctx: Ctx, start: Path, depth: number): LineEnd {
  let cur = start;
  let prev: Path | null = null;
  let moved = false;
  // Comments before the first move of a variation belong to that move: held until it exists.
  let pendingBefore: PgnToken[] = [];

  const comment = (t: PgnToken & { kind: "comment" }): void => {
    if (t.unterminated)
      diag(
        ctx,
        t,
        "unterminated-comment",
        "warning",
        "comment is missing its closing }; it runs to the end of the input",
      );
    if (!moved && depth > 0) {
      pendingBefore.push(t);
      return;
    }
    annotate(ctx, t, cur, "after", t.text);
  };

  while (ctx.i < ctx.tokens.length) {
    const t = ctx.tokens[ctx.i++] as PgnToken;
    switch (t.kind) {
      case "tag":
      case "moveNumber":
        break;
      case "junk":
        diag(
          ctx,
          t,
          "unexpected-token",
          "warning",
          `ignored unexpected text "${t.text.slice(0, 40)}"`,
        );
        break;
      case "comment":
        comment(t);
        break;
      case "move": {
        const symbolNag = NAG_BY_SYMBOL[t.text];
        if (symbolNag !== undefined) {
          if (moved) apply(ctx, t, addNag(ctx.game, cur, symbolNag));
          break;
        }
        const node = nodeAt(ctx.game, cur);
        const parsed = parseSan((node as NonNullable<typeof node>).position, t.text);
        if (!parsed.ok) {
          const code =
            parsed.error.code === "unparseable"
              ? "invalid-san"
              : parsed.error.code === "ambiguous"
                ? "ambiguous-move"
                : "illegal-move";
          const e = diag(ctx, t, code, "error", parsed.error.message);
          if (ctx.options.onBadMove === "strict") {
            ctx.fatal = e;
            return "stop";
          }
          if (depth === 0) return "stop";
          skipVariation(ctx);
          return "close";
        }
        const added = addMove(ctx.game, cur, parsed.value);
        const path = apply(ctx, t, added);
        if (path === null) return "stop";
        prev = cur;
        cur = path;
        moved = true;
        for (const c of pendingBefore)
          annotate(ctx, c, cur, "before", c.kind === "comment" ? c.text : "");
        pendingBefore = [];
        break;
      }
      case "nag":
        if (t.value < 1 || t.value > 255)
          diag(ctx, t, "invalid-nag", "warning", `NAG $${t.value} is outside 1..255`);
        else if (!moved)
          diag(
            ctx,
            t,
            "unexpected-token",
            "warning",
            `NAG $${t.value} before any move was ignored`,
          );
        else apply(ctx, t, addNag(ctx.game, cur, t.value));
        break;
      case "suffix": {
        const nag = NAG_BY_SUFFIX[t.text];
        if (nag === undefined)
          diag(ctx, t, "invalid-nag", "warning", `unknown annotation "${t.text}"`);
        else if (moved) apply(ctx, t, addNag(ctx.game, cur, nag));
        else
          diag(
            ctx,
            t,
            "unexpected-token",
            "warning",
            `annotation "${t.text}" before any move was ignored`,
          );
        break;
      }
      case "open":
        if (prev === null) {
          diag(ctx, t, "variation-without-move", "error", "variation before any move was skipped");
          skipVariation(ctx);
        } else if (depth + 1 > ctx.maxDepth) {
          diag(
            ctx,
            t,
            "variation-too-deep",
            "error",
            `variations nested deeper than ${ctx.maxDepth}: the rest of the game was skipped`,
          );
          return "stop";
        } else {
          const r = line(ctx, prev, depth + 1);
          if (r === "stop") return "stop";
        }
        break;
      case "close":
        if (depth > 0) return "close";
        diag(ctx, t, "unbalanced-variation", "warning", 'unmatched ")" ignored');
        break;
      case "result":
        if (depth === 0) {
          ctx.result = t.value;
          return "eof";
        }
        diag(
          ctx,
          t,
          "unexpected-token",
          "warning",
          `result "${t.value}" inside a variation ignored`,
        );
        break;
    }
  }
  if (depth > 0) {
    const last = ctx.tokens[ctx.tokens.length - 1] as PgnToken;
    diag(ctx, last, "unbalanced-variation", "warning", 'variation is missing its closing ")"');
  }
  return "eof";
}

/** Splits a comment into text and commands, stores both on the node at `path`. */
function annotate(
  ctx: Ctx,
  at: { line: number; column: number },
  path: Path,
  slot: "before" | "after",
  raw: string,
): void {
  const parsed = parseCommentCommands(raw, { keepEmt: true });
  for (const issue of parsed.issues)
    diag(ctx, at, "invalid-command", "warning", `${issue.message} (kept as text)`);
  if (parsed.clock !== null) apply(ctx, at, setClock(ctx.game, path, parsed.clock));
  if (parsed.eval !== null) apply(ctx, at, setEval(ctx.game, path, parsed.eval));
  if (parsed.shapes.length > 0) {
    const old = nodeAt(ctx.game, path)?.shapes ?? [];
    apply(ctx, at, setShapes(ctx.game, path, [...old, ...parsed.shapes]));
  }
  if (parsed.text === "") return;
  const old = nodeAt(ctx.game, path)?.comments[slot] ?? "";
  apply(
    ctx,
    at,
    setComment(ctx.game, path, slot, old === "" ? parsed.text : `${old} ${parsed.text}`),
  );
}
