// PGN writer: a `Game` tree back to PGN text. The inverse of parser.ts, held to one contract:
//
//   parse(write(parse(x))) has the same content as parse(x)      (equal.ts defines "same")
//
// and to one property: the output is canonical. It depends only on the game's content, never on
// the clock, a random number or a Map's iteration order, so the same game always gives the same
// bytes. That is what makes exports diffable, cacheable and hashable.
// See docs/learn/0026-canonical-serialisation-and-round-trips.md.
//
// Two stages, each simple on its own:
//   1. game tree -> a flat list of "units" (move number + SAN, a NAG, one comment word, ...)
//   2. units -> lines, filled greedily up to `maxLineLength` (PGN export format, §8.2.6)
// Stage 2 only ever breaks a line *between* units, so wrapping can never split a token.
import { pieceAt } from "../board.ts";
import { toFen } from "../fen.ts";
import { moveToSan } from "../notation.ts";
import { type Position, positionsEqual, startingPosition } from "../position.ts";
import type { Game, Node } from "../tree/types.ts";
import { Color, PieceType } from "../types.ts";
import { formatCommands, formatShapes } from "./commands.ts";

/** How `writePgn` formats a game. Every field is optional; the defaults give PGN export format. */
export interface PgnWriteOptions {
  /**
   * Longest movetext line, in characters. Default 79: the spec's export format asks for lines of
   * "less than 80 printing characters" so a file reads in an 80-column terminal. `null` writes
   * the movetext on one line (only a `;` comment forces a break). A single unit longer than the
   * limit (a very long word in a comment) gets a line of its own; it is never cut.
   */
  readonly maxLineLength?: number | null;
  /** `"numeric"` (default) writes `$1`; `"symbolic"` writes `!` `?` `!!` `??` `!?` `?!` for $1..$6. */
  readonly nags?: "numeric" | "symbolic";
  /** Drop comment text, `[%eval]` and arrows/squares (someone's commentary on the game). */
  readonly stripComments?: boolean;
  /** Write the mainline only, without `( ... )` variations. */
  readonly stripVariations?: boolean;
  /** Drop `[%clk]` (the clock is part of the game record, so it has its own switch). */
  readonly stripClocks?: boolean;
  /** Bare game score: strips comments, variations, clocks and NAGs. */
  readonly mainlineOnly?: boolean;
}

/** The Seven Tag Roster in the order PGN requires (§8.1.1). */
export const SEVEN_TAG_ROSTER = [
  "Event",
  "Site",
  "Date",
  "Round",
  "White",
  "Black",
  "Result",
] as const;

/** What PGN writes for an unknown roster value (§8.1.1). `Result` always comes from the game. */
export const ROSTER_PLACEHOLDERS: Readonly<Record<string, string>> = {
  Event: "?",
  Site: "?",
  Date: "????.??.??",
  Round: "?",
  White: "?",
  Black: "?",
};

/** Tags the writer derives from the tree (the start position) instead of copying from `headers`. */
const SETUP_TAGS = new Set(["Variant", "SetUp", "FEN"]);
const ROSTER_SET = new Set<string>(SEVEN_TAG_ROSTER);
/** The characters the lexer accepts in a tag name. Other names cannot be written back. */
const TAG_NAME = /^[A-Za-z0-9_-]+$/;
const SYMBOL_BY_NAG: Readonly<Record<number, string>> = {
  1: "!",
  2: "?",
  3: "!!",
  4: "??",
  5: "!?",
  6: "?!",
};

interface Settings {
  readonly maxLineLength: number;
  readonly symbolicNags: boolean;
  readonly comments: boolean;
  readonly variations: boolean;
  readonly clocks: boolean;
  readonly nags: boolean;
}

function settings(options: PgnWriteOptions): Settings {
  const bare = options.mainlineOnly === true;
  return {
    maxLineLength:
      options.maxLineLength === null ? Number.POSITIVE_INFINITY : (options.maxLineLength ?? 79),
    symbolicNags: options.nags === "symbolic",
    comments: !bare && options.stripComments !== true,
    variations: !bare && options.stripVariations !== true,
    clocks: !bare && options.stripClocks !== true,
    nags: !bare,
  };
}

/**
 * Writes one game as PGN: tag pairs, a blank line, the movetext, and a final newline.
 * Never throws for a valid `Game`, and the same game always produces the same string.
 */
export function writePgn(game: Game, options: PgnWriteOptions = {}): string {
  const tags = pgnTags(game).map(([name, value]) => `[${name} "${escapeTagValue(value)}"]`);
  return `${tags.join("\n")}\n\n${writeMovetext(game, settings(options))}\n`;
}

/** Writes several games, separated by a blank line (the layout of a `.pgn` database file). */
export function writePgnGames(games: readonly Game[], options: PgnWriteOptions = {}): string {
  return games.map((g) => writePgn(g, options)).join("\n");
}

// ---------------------------------------------------------------------------------------------
// Tag pairs
// ---------------------------------------------------------------------------------------------

/**
 * The tag pairs `writePgn` writes, in order:
 *   1. the Seven Tag Roster, always all seven (missing ones get their `?` placeholder; `Result`
 *      is the game's result, so header and movetext can never disagree);
 *   2. `Variant`, `SetUp`, `FEN` when the start position needs them (derived from the tree);
 *   3. every other header in the game's insertion order (the order of the source file).
 * Headers whose name the lexer could not read back are skipped.
 */
export function pgnTags(game: Game): [string, string][] {
  const headers = game.headers;
  const tags: [string, string][] = SEVEN_TAG_ROSTER.map((name) => [
    name,
    name === "Result" ? game.result : (headers[name] ?? (ROSTER_PLACEHOLDERS[name] as string)),
  ]);
  const start = game.root.position;
  const variant = headers["Variant"] ?? (needsChess960(start) ? "Chess960" : undefined);
  if (variant !== undefined) tags.push(["Variant", variant]);
  if (headers["FEN"] !== undefined || !positionsEqual(start, startingPosition())) {
    tags.push(["SetUp", "1"], ["FEN", toFen(start)]);
  }
  for (const [name, value] of Object.entries(headers)) {
    if (ROSTER_SET.has(name) || SETUP_TAGS.has(name) || !TAG_NAME.test(name)) continue;
    tags.push([name, value]);
  }
  return tags;
}

/**
 * Escapes a tag value for `[Name "value"]`: `\` and `"` get a backslash (§8.1). A tag pair must
 * fit on one line, so line breaks and tabs become spaces.
 */
export function escapeTagValue(value: string): string {
  return value.replace(/[\\"]/g, "\\$&").replace(/[\r\n\t]/g, " ");
}

/**
 * True when the castling rights only make sense in Chess960: a king that may castle but is not on
 * the e-file, or a castling rook not on the a/h file. Such a game needs `[Variant "Chess960"]`.
 */
export function needsChess960(position: Position): boolean {
  for (const color of [Color.White, Color.Black]) {
    const side = color === Color.White ? position.castling.white : position.castling.black;
    if (side.kingSide === null && side.queenSide === null) continue;
    const rank = color === Color.White ? 0 : 7;
    const king = pieceAt(position.board, rank * 8 + 4);
    if (king === null || king.type !== PieceType.King || king.color !== color) return true;
    if (side.kingSide !== null && side.kingSide !== 7) return true;
    if (side.queenSide !== null && side.queenSide !== 0) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------------------------
// Movetext, stage 1: tree -> units
// ---------------------------------------------------------------------------------------------

/** The smallest piece of movetext. Stage 2 may break a line before a unit, never inside one. */
interface Unit {
  text: string;
  /** False when a line break before this unit would change how it reads back. */
  readonly breakable: boolean;
  /** A `;` comment: it runs to the end of the line, so a line break must follow it. */
  readonly lineComment: boolean;
}

const unit = (text: string, breakable = true): Unit => ({ text, breakable, lineComment: false });

function writeMovetext(game: Game, s: Settings): string {
  const units: Unit[] = [];
  const root = game.root;
  // PGN has one comment slot before the first move; the root's two slots both go there.
  pushComment(units, root.comments.before, null, s);
  pushComment(units, root.comments.after, root, s);
  const first = root.children[0];
  if (first !== undefined) writeLine(units, root, first, s);
  units.push(unit(game.result));
  return layout(units, s.maxLineLength);
}

/**
 * Writes `first` (a child of `parent`) and then follows the mainline below it. After each
 * mainline move come its alternatives in parentheses: in PGN `1. e4 (1. d4) 1... e5`, the
 * variation `(1. d4)` replaces the move written just before it. Nesting is recursion, exactly
 * mirroring the parser's `line()`; the parser caps the depth, so the stack stays small.
 */
function writeLine(units: Unit[], parent: Node, first: Node, s: Settings): void {
  let p = parent;
  let n = first;
  let forceNumber = true; // a line always starts with a move number, even for Black (`1...`)
  for (;;) {
    forceNumber = writeMove(units, p, n, forceNumber, s);
    if (s.variations && n === p.children[0]) {
      for (const alt of p.children.slice(1)) {
        const start = units.length;
        writeLine(units, p, alt, s);
        (units[start] as Unit).text = `(${(units[start] as Unit).text}`;
        closeVariation(units);
        forceNumber = true; // `2... Nf6` after a variation, so the reader knows where we are
      }
    }
    const next = n.children[0];
    if (next === undefined) return;
    p = n;
    n = next;
  }
}

/** `)` sticks to the last unit, unless that is a `;` comment, which would swallow it. */
function closeVariation(units: Unit[]): void {
  const last = units[units.length - 1] as Unit;
  if (last.lineComment) units.push(unit(")"));
  else last.text += ")";
}

/**
 * Writes one move: its "before" comment, move number, SAN, NAGs and "after" comment. Returns
 * whether the next move must repeat its number (after a comment, `e5 {good} 2. Nf3` is fine for
 * White, but Black needs `1... e5` so the reader is not lost).
 */
function writeMove(
  units: Unit[],
  parent: Node,
  node: Node,
  forceNumber: boolean,
  s: Settings,
): boolean {
  const force = pushComment(units, node.comments.before, null, s) || forceNumber;
  const position = parent.position;
  const n = position.fullmoveNumber;
  const number = position.turn === Color.White ? `${n}. ` : force ? `${n}... ` : "";
  // Every non-root node has a move; the root is never passed here.
  const san = moveToSan(position, node.move as NonNullable<Node["move"]>);
  const nags = s.nags ? node.nags : [];
  // Symbolic mode glues the first of $1..$6 to the move (`e4!?`); any other NAG stays `$n`,
  // because `e4!?!` would read back as one unknown suffix.
  const glued = s.symbolicNags ? nags.find((g) => SYMBOL_BY_NAG[g] !== undefined) : undefined;
  units.push(unit(number + san + (glued === undefined ? "" : SYMBOL_BY_NAG[glued])));
  for (const g of nags) if (g !== glued) units.push(unit(`$${g}`));
  return pushComment(units, node.comments.after, node, s);
}

/** The commands (`[%eval]`, `[%clk]`, `[%cal]`, `[%csl]`) of a node, in Lichess order. */
function commandParts(node: Node, s: Settings): string[] {
  const parts: string[] = [];
  if (s.comments && node.eval !== null) parts.push(formatCommands({ eval: node.eval }));
  if (s.clocks && node.clock !== null) parts.push(formatCommands({ clock: node.clock }));
  if (s.comments) {
    const arrows = formatShapes(node.shapes.filter((x) => x.dest !== null));
    const squares = formatShapes(node.shapes.filter((x) => x.dest === null));
    if (arrows !== "") parts.push(arrows);
    if (squares !== "") parts.push(squares);
  }
  return parts;
}

/**
 * Pushes one comment: the commands of `node` (null: none) and the text, with its whitespace
 * collapsed to single spaces. Returns false when there was nothing to write.
 *
 * Braces: `{...}` cannot contain `}` and PGN has no escape for it. Instead of dropping or
 * replacing the character, a comment containing `}` is written as a `;` comment, which runs to
 * the end of the line and may contain anything. The text survives unchanged; the price is a
 * forced line break and a line that may exceed the limit.
 */
function pushComment(units: Unit[], text: string, node: Node | null, s: Settings): boolean {
  const words = s.comments ? text.split(/\s+/).filter((w) => w !== "") : [];
  // Commands first: a stray `[%` in the text (`{ see [%foo }`) would otherwise reach forward to
  // the `]` of the next command and swallow it on the way back in.
  const parts = [...(node === null ? [] : commandParts(node, s)), ...words];
  if (parts.length === 0) return false;
  if (parts.some((p) => p.includes("}"))) {
    units.push({ text: `; ${parts.join(" ")}`, breakable: true, lineComment: true });
    return true;
  }
  parts[0] = `{ ${parts[0]}`;
  parts[parts.length - 1] = `${parts[parts.length - 1]} }`;
  // Never start a line inside a comment with `[Name` or `%`. Our lexer takes `[Name "` at the
  // start of a line for a tag pair (its recovery from a missing `}`) and would cut the comment
  // short. The spec's `%` escape line (§6) does not exempt comments, so a strict reader may drop it.
  for (const [i, p] of parts.entries()) units.push(unit(p, i === 0 || !/^(\[[\w-]|%)/.test(p)));
  return true;
}

// ---------------------------------------------------------------------------------------------
// Movetext, stage 2: units -> lines
// ---------------------------------------------------------------------------------------------

/**
 * Greedy line filling: put each unit on the current line if it fits, otherwise start a new line.
 * Greedy is what every PGN tool does (and optimal-fit like TeX buys nothing for movetext).
 */
function layout(units: readonly Unit[], maxLineLength: number): string {
  const lines: string[] = [];
  let line = "";
  for (const u of units) {
    if (line === "") line = u.text;
    else if (u.breakable && line.length + 1 + u.text.length > maxLineLength) {
      lines.push(line);
      line = u.text;
    } else line += ` ${u.text}`;
    if (u.lineComment) {
      lines.push(line);
      line = "";
    }
  }
  if (line !== "") lines.push(line);
  return lines.join("\n");
}
