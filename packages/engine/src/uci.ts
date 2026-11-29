import type { Move } from "@kingside/chess-core";
import { moveToUci } from "@kingside/chess-core";
import { EngineError } from "./errors.ts";
import type {
  AnalysisInfo,
  AnalysisLimits,
  EngineOptionSpec,
  OptionValue,
  Score,
  ScoreBound,
  Wdl,
} from "./types.ts";

// ---------------------------------------------------------------------------------------------
// Commands: GUI -> engine. Pure string builders, so every transport sends identical bytes.
// ---------------------------------------------------------------------------------------------

/** A UCI command is one line: a newline inside an argument would smuggle in a second command. */
function assertSingleLine(text: string, what: string): void {
  if (/[\r\n]/.test(text)) {
    throw new EngineError("invalid-argument", `${what} must not contain a line break`);
  }
}

function assertPositiveInt(value: number, what: string): void {
  if (!Number.isInteger(value) || value <= 0) {
    throw new EngineError("invalid-argument", `${what} must be a positive integer, got ${value}`);
  }
}

export const UCI = "uci";
export const IS_READY = "isready";
export const NEW_GAME = "ucinewgame";
export const STOP = "stop";
export const QUIT = "quit";

export function setOptionCommand(name: string, value?: OptionValue): string {
  assertSingleLine(name, "option name");
  if (name.trim() === "") throw new EngineError("invalid-argument", "option name is empty");
  if (value === undefined) return `setoption name ${name}`;
  const text = typeof value === "boolean" ? (value ? "true" : "false") : String(value);
  assertSingleLine(text, "option value");
  return `setoption name ${name} value ${text}`;
}

/** `position fen <fen> [moves ...]`. Always uses a FEN so the engine needs no game history. */
export function positionCommand(fen: string, moves: readonly string[] = []): string {
  assertSingleLine(fen, "FEN");
  return moves.length === 0
    ? `position fen ${fen}`
    : `position fen ${fen} moves ${moves.join(" ")}`;
}

/** `go` with the limits given; none at all gives `go infinite`. */
export function goCommand(
  limits: AnalysisLimits,
  searchMoves: readonly Move[] = [],
  chess960 = false,
): string {
  const parts = ["go"];
  if (searchMoves.length > 0) {
    parts.push("searchmoves", ...searchMoves.map((move) => moveToUci(move, chess960)));
  }
  const add = (keyword: string, value: number | undefined) => {
    if (value === undefined) return;
    assertPositiveInt(value, keyword);
    parts.push(keyword, String(value));
  };
  add("depth", limits.depth);
  add("movetime", limits.movetime);
  add("nodes", limits.nodes);
  add("mate", limits.mate);
  if (parts.length === 1) parts.push("infinite");
  return parts.join(" ");
}

// ---------------------------------------------------------------------------------------------
// Messages: engine -> GUI. The parser never throws; a line it cannot read becomes `unknown`.
// ---------------------------------------------------------------------------------------------

/**
 * Everything an `info` line can carry. All fields are optional because engines report different
 * subsets per line (`info currmove`, `info string`, `info depth ... score ... pv ...`).
 */
export interface UciInfo {
  depth?: number;
  seldepth?: number;
  multipv?: number;
  score?: Score;
  wdl?: Wdl;
  nodes?: number;
  nps?: number;
  time?: number;
  hashfull?: number;
  tbhits?: number;
  cpuload?: number;
  currmove?: string;
  currmovenumber?: number;
  pv?: string[];
  refutation?: string[];
  /** Free text after `string`; it swallows the rest of the line. */
  string?: string;
}

export type UciMessage =
  | { readonly type: "uciok" }
  | { readonly type: "readyok" }
  | { readonly type: "id"; readonly field: "name" | "author"; readonly value: string }
  | { readonly type: "option"; readonly spec: EngineOptionSpec }
  | { readonly type: "bestmove"; readonly move: string | null; readonly ponder: string | null }
  | { readonly type: "info"; readonly info: UciInfo }
  | { readonly type: "unknown"; readonly line: string };

const INFO_KEYWORDS: ReadonlySet<string> = new Set([
  "depth",
  "seldepth",
  "multipv",
  "score",
  "currmove",
  "currmovenumber",
  "hashfull",
  "nps",
  "tbhits",
  "sbhits",
  "cpuload",
  "nodes",
  "time",
  "pv",
  "refutation",
  "currline",
  "wdl",
  "string",
]);

function toInt(token: string | undefined): number | undefined {
  if (token === undefined || !/^-?\d+$/.test(token)) return undefined;
  return Number(token);
}

/** Tokens from `start` up to (not including) the next info keyword. */
function takeUntilKeyword(tokens: readonly string[], start: number): string[] {
  let end = start;
  while (end < tokens.length && !INFO_KEYWORDS.has(tokens[end] as string)) end += 1;
  return tokens.slice(start, end);
}

/** Parses the tokens after `info`. Unknown tokens are skipped one at a time, never fatal. */
export function parseInfo(tokens: readonly string[]): UciInfo {
  const info: UciInfo = {};
  let i = 0;
  while (i < tokens.length) {
    const keyword = tokens[i] as string;
    i += 1;
    switch (keyword) {
      case "depth":
      case "seldepth":
      case "multipv":
      case "nodes":
      case "nps":
      case "time":
      case "hashfull":
      case "tbhits":
      case "cpuload":
      case "currmovenumber": {
        const value = toInt(tokens[i]);
        if (value !== undefined) {
          info[keyword] = value;
          i += 1;
        }
        break;
      }
      case "currmove":
        if (tokens[i] !== undefined && !INFO_KEYWORDS.has(tokens[i] as string)) {
          info.currmove = tokens[i] as string;
          i += 1;
        }
        break;
      case "score": {
        const kind = tokens[i];
        const value = toInt(tokens[i + 1]);
        if ((kind === "cp" || kind === "mate") && value !== undefined) {
          i += 2;
          let bound: ScoreBound | undefined;
          if (tokens[i] === "lowerbound") bound = "lower";
          else if (tokens[i] === "upperbound") bound = "upper";
          if (bound !== undefined) i += 1;
          info.score = bound === undefined ? { kind, value } : { kind, value, bound };
        }
        break;
      }
      case "wdl": {
        const [win, draw, loss] = [toInt(tokens[i]), toInt(tokens[i + 1]), toInt(tokens[i + 2])];
        if (win !== undefined && draw !== undefined && loss !== undefined) {
          info.wdl = { win, draw, loss };
          i += 3;
        }
        break;
      }
      case "pv": {
        const moves = takeUntilKeyword(tokens, i);
        info.pv = moves;
        i += moves.length;
        break;
      }
      case "refutation": {
        const moves = takeUntilKeyword(tokens, i);
        info.refutation = moves;
        i += moves.length;
        break;
      }
      case "currline": {
        // `currline [cpunr] move ...`: not used by Kingside, but must not leak into other fields.
        i += takeUntilKeyword(tokens, i).length;
        break;
      }
      case "string":
        info.string = tokens.slice(i).join(" ");
        i = tokens.length;
        break;
      default:
        // Unknown token (a field a newer engine added): skip just this token and resync.
        break;
    }
  }
  return info;
}

/** Splits `name <words> type ...` style option lines on their keywords. */
function parseOption(tokens: readonly string[]): EngineOptionSpec | null {
  const keywords = new Set(["name", "type", "default", "min", "max", "var"]);
  const fields = new Map<string, string[]>();
  const vars: string[] = [];
  let current: string | null = null;
  let buffer: string[] = [];
  const flush = () => {
    if (current === null) return;
    if (current === "var") vars.push(buffer.join(" "));
    else fields.set(current, buffer);
  };
  for (const token of tokens) {
    if (keywords.has(token)) {
      // An option whose name contains a keyword word is not supported; engines avoid them.
      flush();
      current = token;
      buffer = [];
    } else {
      buffer.push(token);
    }
  }
  flush();

  const name = fields.get("name")?.join(" ");
  const type = fields.get("type")?.join(" ");
  if (name === undefined || name === "" || type === undefined) return null;
  const def = fields.get("default")?.join(" ") ?? "";
  switch (type) {
    case "spin": {
      const min = toInt(fields.get("min")?.[0]);
      const max = toInt(fields.get("max")?.[0]);
      const value = toInt(def);
      if (min === undefined || max === undefined || value === undefined) return null;
      return { type: "spin", name, default: value, min, max };
    }
    case "check":
      return { type: "check", name, default: def === "true" };
    case "combo":
      return { type: "combo", name, default: def, choices: vars };
    case "string":
      return { type: "string", name, default: def === "<empty>" ? "" : def };
    case "button":
      return { type: "button", name };
    default:
      return null;
  }
}

function moveOrNull(token: string | undefined): string | null {
  return token === undefined || token === "(none)" || token === "0000" ? null : token;
}

/** Parses one engine line. Total: any input yields a message, unrecognised ones as `unknown`. */
export function parseLine(raw: string): UciMessage {
  const line = raw.trim();
  const tokens = line.split(/\s+/);
  switch (tokens[0]) {
    case "uciok":
      return { type: "uciok" };
    case "readyok":
      return { type: "readyok" };
    case "id": {
      const field = tokens[1];
      if (field === "name" || field === "author") {
        return { type: "id", field, value: tokens.slice(2).join(" ") };
      }
      break;
    }
    case "option": {
      const spec = parseOption(tokens.slice(1));
      if (spec !== null) return { type: "option", spec };
      break;
    }
    case "bestmove": {
      if (tokens.length < 2) break;
      const ponderAt = tokens.indexOf("ponder");
      return {
        type: "bestmove",
        move: moveOrNull(tokens[1]),
        ponder: ponderAt === -1 ? null : moveOrNull(tokens[ponderAt + 1]),
      };
    }
    case "info":
      return { type: "info", info: parseInfo(tokens.slice(1)) };
    default:
      break;
  }
  return { type: "unknown", line };
}

/**
 * Narrows a raw `info` to a reportable {@link AnalysisInfo}: it needs a depth, a score and a
 * non-empty pv. Progress lines (`currmove`, `string`, `hashfull` only) return null.
 */
export function toAnalysisInfo(info: UciInfo): AnalysisInfo | null {
  if (info.depth === undefined || info.score === undefined) return null;
  if (info.pv === undefined || info.pv.length === 0) return null;
  const out: { -readonly [K in keyof AnalysisInfo]: AnalysisInfo[K] } = {
    depth: info.depth,
    multipv: info.multipv ?? 1,
    score: info.score,
    pv: info.pv,
  };
  if (info.seldepth !== undefined) out.seldepth = info.seldepth;
  if (info.nodes !== undefined) out.nodes = info.nodes;
  if (info.nps !== undefined) out.nps = info.nps;
  if (info.time !== undefined) out.time = info.time;
  if (info.hashfull !== undefined) out.hashfull = info.hashfull;
  if (info.tbhits !== undefined) out.tbhits = info.tbhits;
  if (info.wdl !== undefined) out.wdl = info.wdl;
  return out;
}
