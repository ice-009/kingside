// Comment commands: `[%clk 0:03:21]`, `[%eval 0.35]`, `[%emt 0:00:05]`, `[%cal Ge2e4]`, `[%csl Rd4]`.
// A comment is free text with machine-readable commands embedded in it. `parseCommentCommands`
// pulls the ones we understand into typed values and hands back the text without them; unknown
// commands and malformed values stay in the text verbatim, so nothing is ever silently lost.
import { squareFromName, squareName } from "../square.ts";
import type { Brush, Eval, Shape } from "../tree/types.ts";

export interface CommandIssue {
  /** The command as written, e.g. `[%clk soon]`. */
  readonly raw: string;
  readonly message: string;
}

export interface CommentCommands {
  /** The comment with every recognised, well-formed command removed. Unknown commands stay. */
  readonly text: string;
  /** Seconds remaining (`%clk`). */
  readonly clock: number | null;
  /** Seconds spent on the move (`%emt`). */
  readonly emt: number | null;
  readonly eval: Eval | null;
  readonly shapes: readonly Shape[];
  /** Malformed values of known commands. Those commands are left in `text`. */
  readonly issues: readonly CommandIssue[];
}

export interface CommandOptions {
  /** Keep well-formed `[%emt]` in the text. The game tree has no field for it yet. */
  readonly keepEmt?: boolean;
}

const BRUSH_BY_LETTER: Readonly<Record<string, Brush>> = {
  G: "green",
  R: "red",
  Y: "yellow",
  B: "blue",
};
const LETTER_BY_BRUSH: Readonly<Record<Brush, string>> = {
  green: "G",
  red: "R",
  yellow: "Y",
  blue: "B",
};

const CLOCK_RE = /^(?:(\d{1,4}):)?(\d{1,2}):(\d{1,2})(?:\.(\d{1,6}))?$/;
const EVAL_CP_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)$/;
const EVAL_MATE_RE = /^#([+-]?\d{1,4})$/;
const SHAPE_RE = /^([GRYBgryb])([a-h][1-8])([a-h][1-8])?$/;

/** `h:mm:ss`, `h:mm:ss.f` or `m:ss` to seconds, or null when it is not a clock. */
export function parseClock(text: string): number | null {
  const m = CLOCK_RE.exec(text);
  if (m === null) return null;
  const whole = Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  const fraction = m[4] === undefined ? 0 : Math.round(Number(`0.${m[4]}`) * 1000);
  return (whole * 1000 + fraction) / 1000;
}

/** Inverse of `parseClock`: `0:03:21`, with a fraction only when there is one (`0:09:58.7`). */
export function formatClock(seconds: number): string {
  const total = Math.round(Math.max(0, seconds) * 1000);
  const ms = total % 1000;
  const s = Math.floor(total / 1000);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  const fraction = ms === 0 ? "" : `.${String(ms).padStart(3, "0").replace(/0+$/, "")}`;
  return `${Math.floor(s / 3600)}:${mm}:${ss}${fraction}`;
}

/** `0.35`, `-1.5`, `#3`, `#-2`, each optionally followed by `,depth` (the depth is validated and dropped). */
export function parseEval(text: string): Eval | null {
  const [value, depth, ...rest] = text.split(",").map((s) => s.trim());
  if (value === undefined || rest.length > 0) return null;
  if (depth !== undefined && !/^\d{1,3}$/.test(depth)) return null;
  const mate = EVAL_MATE_RE.exec(value);
  if (mate !== null) return { mate: Number(mate[1]) };
  if (!EVAL_CP_RE.test(value)) return null;
  const pawns = Number(value);
  return Number.isFinite(pawns) ? { cp: Math.round(pawns * 100) } : null;
}

export function formatEval(evaluation: Eval): string {
  if ("mate" in evaluation) return `#${evaluation.mate}`;
  return (evaluation.cp / 100).toFixed(2);
}

/** `Ge2e4,Rb1c3` (arrows) or `Gd5,Ra1` (squares). Returns null if any item is malformed. */
export function parseShapes(text: string, kind: "arrows" | "squares"): Shape[] | null {
  const shapes: Shape[] = [];
  for (const item of text.split(/[\s,]+/)) {
    if (item === "") continue;
    const m = SHAPE_RE.exec(item);
    if (m === null) return null;
    const orig = squareFromName(m[2] as string);
    const dest = m[3] === undefined ? null : squareFromName(m[3]);
    if (orig === null || (kind === "arrows") !== (dest !== null)) return null;
    shapes.push({
      orig,
      // An arrow from a square to itself is how some tools draw a circle.
      dest: dest === orig ? null : dest,
      brush: BRUSH_BY_LETTER[(m[1] as string).toUpperCase()] as Brush,
    });
  }
  return shapes.length > 0 ? shapes : null;
}

/** Canonical command text for the shapes: `[%cal ...]` for arrows, `[%csl ...]` for squares ("" if none). */
export function formatShapes(shapes: readonly Shape[]): string {
  const item = (s: Shape) =>
    `${LETTER_BY_BRUSH[s.brush]}${squareName(s.orig)}${s.dest === null ? "" : squareName(s.dest)}`;
  const arrows = shapes.filter((s) => s.dest !== null).map(item);
  const squares = shapes.filter((s) => s.dest === null).map(item);
  const parts: string[] = [];
  if (arrows.length > 0) parts.push(`[%cal ${arrows.join(",")}]`);
  if (squares.length > 0) parts.push(`[%csl ${squares.join(",")}]`);
  return parts.join(" ");
}

export interface CommandValues {
  readonly clock?: number | null;
  readonly eval?: Eval | null;
  readonly emt?: number | null;
  readonly shapes?: readonly Shape[];
}

/** Canonical command text, always in the order eval, clk, emt, cal, csl (what Lichess writes). */
export function formatCommands(values: CommandValues): string {
  const parts: string[] = [];
  if (values.eval != null) parts.push(`[%eval ${formatEval(values.eval)}]`);
  if (values.clock != null) parts.push(`[%clk ${formatClock(values.clock)}]`);
  if (values.emt != null) parts.push(`[%emt ${formatClock(values.emt)}]`);
  const shapes = formatShapes(values.shapes ?? []);
  if (shapes !== "") parts.push(shapes);
  return parts.join(" ");
}

/**
 * Extracts the known commands from a comment. Scans left to right with `indexOf`, so cost is
 * linear in the comment length. If a command appears twice the later one wins.
 */
export function parseCommentCommands(
  comment: string,
  options: CommandOptions = {},
): CommentCommands {
  let clock: number | null = null;
  let emt: number | null = null;
  let evaluation: Eval | null = null;
  const shapes: Shape[] = [];
  const issues: CommandIssue[] = [];
  let text = "";
  let at = 0;

  for (;;) {
    const open = comment.indexOf("[%", at);
    const close = open < 0 ? -1 : comment.indexOf("]", open);
    if (open < 0 || close < 0) {
      text += comment.slice(at);
      break;
    }
    text += comment.slice(at, open);
    const raw = comment.slice(open, close + 1);
    const inner = comment.slice(open + 2, close);
    const space = inner.search(/\s/);
    const name = space < 0 ? inner : inner.slice(0, space);
    const args = space < 0 ? "" : inner.slice(space).trim();
    at = close + 1;

    let consumed = false;
    const bad = (what: string) => issues.push({ raw, message: `malformed ${what}: "${args}"` });
    switch (name) {
      case "clk": {
        const v = parseClock(args);
        if (v === null) bad("%clk");
        else {
          clock = v;
          consumed = true;
        }
        break;
      }
      case "emt": {
        const v = parseClock(args);
        if (v === null) bad("%emt");
        else {
          emt = v;
          consumed = options.keepEmt !== true;
        }
        break;
      }
      case "eval": {
        const v = parseEval(args);
        if (v === null) bad("%eval");
        else {
          evaluation = v;
          consumed = true;
        }
        break;
      }
      case "cal":
      case "csl": {
        const v = parseShapes(args, name === "cal" ? "arrows" : "squares");
        if (v === null) bad(`%${name}`);
        else {
          shapes.push(...v);
          consumed = true;
        }
        break;
      }
      default:
        break; // unknown command: keep it, in place
    }
    if (consumed) {
      // Drop the spaces after a removed command so "a [%clk 1] b" becomes "a b", not "a  b".
      while (comment.charCodeAt(at) === 32) at++;
    } else {
      text += raw;
    }
  }
  return { text: text.trim(), clock, emt, eval: evaluation, shapes, issues };
}
