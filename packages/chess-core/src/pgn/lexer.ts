// PGN lexer: turns text into tokens. Pull-based and chunk-aware so the same code serves the
// in-memory parser (#89) and the multi-GB streaming reader (#106): `feed()` chunks in, `next()`
// tokens out. It never throws and never backtracks over the input: every character is looked at
// a constant number of times, so hostile input cannot trigger quadratic or exponential behaviour.
// See docs/learn/0018-parsing-messy-real-world-input.md.
import type { GameResult } from "../tree/types.ts";

interface Position {
  /** 1-based line of the token's first character. */
  readonly line: number;
  /** 1-based column (UTF-16 units) of the token's first character. */
  readonly column: number;
}

export type PgnToken = Position &
  (
    | { readonly kind: "tag"; readonly name: string; readonly value: string }
    | { readonly kind: "comment"; readonly text: string; readonly unterminated: boolean }
    | { readonly kind: "move"; readonly text: string }
    | { readonly kind: "moveNumber" }
    | { readonly kind: "nag"; readonly value: number }
    | { readonly kind: "suffix"; readonly text: string }
    | { readonly kind: "open" }
    | { readonly kind: "close" }
    | { readonly kind: "result"; readonly value: GameResult }
    /** Text the lexer could not make sense of (malformed tag, stray character). */
    | { readonly kind: "junk"; readonly text: string }
  );

// Character classes as a lookup table: one array read per character, no regex.
const SYMBOL = new Uint8Array(128);
for (const c of "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_+#=:-/") {
  SYMBOL[c.charCodeAt(0)] = 1;
}
// Non-ASCII characters that appear inside moves and results: the half sign and typographic dashes.
const isSymbol = (code: number): boolean =>
  code < 128
    ? SYMBOL[code] === 1
    : code === 0xbd || code === 0x2011 || code === 0x2013 || code === 0x2212;
const isDigit = (code: number): boolean => code >= 48 && code <= 57;
const isSpace = (code: number): boolean =>
  code === 32 ||
  code === 9 ||
  code === 10 ||
  code === 13 ||
  code === 11 ||
  code === 12 ||
  code === 0xa0;
const isTagName = (code: number): boolean =>
  (code >= 48 && code <= 57) ||
  (code >= 65 && code <= 90) ||
  (code >= 97 && code <= 122) ||
  code === 95 ||
  code === 45;

const RESULTS: Readonly<Record<string, GameResult>> = {
  "1-0": "1-0",
  "0-1": "0-1",
  "1/2-1/2": "1/2-1/2",
  "1/2": "1/2-1/2",
  "½-½": "1/2-1/2",
  "½": "1/2-1/2",
  "1–0": "1-0",
  "0–1": "0-1",
  "*": "*",
};

const SENTINEL = null;

const TAG_LINE = /\[[A-Za-z0-9_-]+[ \t]+"/y;

/** Index of the "\n" before the first line in [from, limit) that looks like `[Name "`, or -1. */
function findTagLine(buf: string, from: number, limit: number): number {
  for (let at = buf.indexOf("\n[", from); at >= 0 && at < limit; at = buf.indexOf("\n[", at + 1)) {
    TAG_LINE.lastIndex = at + 1;
    if (TAG_LINE.test(buf)) return at;
  }
  return -1;
}

/**
 * Incremental tokenizer. Usage:
 *
 *   const lexer = new PgnLexer();
 *   lexer.feed(chunk);            // any number of times, chunks may split tokens anywhere
 *   for (let t = lexer.next(); t !== null; t = lexer.next()) use(t);   // null = need more input
 *   lexer.end();                  // no more chunks; drain next() once more to flush the tail
 *
 * A token that touches the end of the buffer is held back until more input (or `end()`) proves
 * where it stops, so `e` + `4` in two chunks is one `e4`, not two tokens.
 */
export class PgnLexer {
  private buf = "";
  private pos = 0;
  private line = 1;
  private col = 1;
  private finished = false;
  private started = false;

  /** Appends a chunk. A leading BOM (U+FEFF) at the very start of the input is dropped. */
  feed(chunk: string): void {
    let text = chunk;
    if (!this.started && text.length > 0) {
      this.started = true;
      if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    }
    // Drop what was already consumed so memory stays proportional to one chunk, not the file.
    this.buf = this.pos === 0 ? this.buf + text : this.buf.slice(this.pos) + text;
    this.pos = 0;
  }

  /** Declares end of input: open comments and half-read tokens are flushed by the next `next()` calls. */
  end(): void {
    this.finished = true;
  }

  /** True once `end()` was called and every token has been returned. */
  get done(): boolean {
    return this.finished && this.pos >= this.buf.length;
  }

  /** Moves the cursor to `to`, keeping line/column up to date. */
  private advance(to: number): void {
    const buf = this.buf;
    for (let i = this.pos; i < to; i++) {
      if (buf.charCodeAt(i) === 10) {
        this.line++;
        this.col = 1;
      } else {
        this.col++;
      }
    }
    this.pos = to;
  }

  /** Next token, or null when the buffer holds no complete token (check `done` to tell EOF apart). */
  next(): PgnToken | null {
    const buf = this.buf;
    const n = buf.length;
    for (;;) {
      // Skip whitespace and stray dots (move-number dots are consumed with the number below).
      let i = this.pos;
      while (i < n) {
        const c = buf.charCodeAt(i);
        if (!isSpace(c) && c !== 46) break;
        i++;
      }
      this.advance(i);
      if (i >= n) return SENTINEL;

      const c = buf.charCodeAt(i);
      const { line, col: column } = this;
      const at = { line, column };

      // Escape mechanism: a line starting with % is ignored (PGN standard 6.1).
      if (c === 37 && column === 1) {
        const eol = buf.indexOf("\n", i);
        if (eol < 0) {
          if (!this.finished) return SENTINEL;
          this.advance(n);
          return SENTINEL;
        }
        this.advance(eol + 1);
        continue;
      }

      switch (c) {
        case 123: {
          // {comment}: ends at the first "}", no nesting. Recovery: if a line starting like a tag
          // pair (`[Name "`) shows up first, the "}" was forgotten, so end the comment there
          // instead of swallowing every game after it.
          const close = buf.indexOf("}", i + 1);
          const resync = findTagLine(buf, i + 1, close < 0 ? n : close);
          if (resync >= 0) {
            const text = buf.slice(i + 1, resync).trim();
            this.advance(resync);
            return { kind: "comment", text, unterminated: true, ...at };
          }
          if (close < 0) {
            if (!this.finished) return SENTINEL;
            const text = buf.slice(i + 1, n).trim();
            this.advance(n);
            return { kind: "comment", text, unterminated: true, ...at };
          }
          const text = buf.slice(i + 1, close).trim();
          this.advance(close + 1);
          return { kind: "comment", text, unterminated: false, ...at };
        }
        case 59: {
          // ;comment to the end of the line.
          const eol = buf.indexOf("\n", i);
          if (eol < 0 && !this.finished) return SENTINEL;
          const stop = eol < 0 ? n : eol;
          const text = buf.slice(i + 1, stop).trim();
          this.advance(stop);
          return { kind: "comment", text, unterminated: false, ...at };
        }
        case 40:
          this.advance(i + 1);
          return { kind: "open", ...at };
        case 41:
          this.advance(i + 1);
          return { kind: "close", ...at };
        case 42:
          this.advance(i + 1);
          return { kind: "result", value: "*", ...at };
        case 36: {
          // $n numeric annotation glyph
          let j = i + 1;
          while (j < n && isDigit(buf.charCodeAt(j))) j++;
          if (j >= n && !this.finished) return SENTINEL;
          const digits = buf.slice(i + 1, j);
          this.advance(j);
          if (digits === "" || digits.length > 4) {
            return { kind: "junk", text: buf.slice(i, j), ...at };
          }
          return { kind: "nag", value: Number(digits), ...at };
        }
        case 33:
        case 63: {
          let j = i + 1;
          while (j < n && (buf.charCodeAt(j) === 33 || buf.charCodeAt(j) === 63)) j++;
          if (j >= n && !this.finished) return SENTINEL;
          const text = buf.slice(i, j);
          this.advance(j);
          return { kind: "suffix", text, ...at };
        }
        case 91:
          return this.tag(i, at);
        case 60: {
          // <reserved> future expansion (PGN 6.2): skip to ">" on the same line. A "<" with no
          // ">" on its line is just a stray character, not a reason to swallow the file.
          let j = i + 1;
          while (j < n && buf.charCodeAt(j) !== 62 && buf.charCodeAt(j) !== 10) j++;
          if (j >= n && !this.finished) return SENTINEL;
          const stop = j < n && buf.charCodeAt(j) === 62 ? j + 1 : i + 1;
          const text = buf.slice(i, stop);
          this.advance(stop);
          return { kind: "junk", text, ...at };
        }
        default:
          break;
      }

      if (isSymbol(c)) {
        let j = i + 1;
        while (j < n && isSymbol(buf.charCodeAt(j))) j++;
        if (j >= n && !this.finished) return SENTINEL;
        const text = buf.slice(i, j);
        this.advance(j);
        const result = RESULTS[text];
        if (result !== undefined) return { kind: "result", value: result, ...at };
        if (isDigit(c) && /^\d+$/.test(text)) return { kind: "moveNumber", ...at };
        return { kind: "move", text, ...at };
      }

      // Anything else (stray punctuation, a lone "}" ...): report it and carry on.
      this.advance(i + 1);
      return { kind: "junk", text: buf[i] as string, ...at };
    }
  }

  /** `[Name "value"]`. Anything malformed becomes one `junk` token covering the damage. */
  private tag(start: number, at: Position): PgnToken | null {
    const buf = this.buf;
    const n = buf.length;
    const more = (): PgnToken | null => SENTINEL;
    const junk = (stop: number): PgnToken => {
      const text = buf.slice(start, stop);
      this.advance(stop);
      return { kind: "junk", text, ...at };
    };
    // On a malformed tag, resync at "]" if it is on this line, otherwise at the end of the line.
    const resync = (from: number): PgnToken | null => {
      for (let k = from; k < n; k++) {
        const ch = buf.charCodeAt(k);
        if (ch === 93) return junk(k + 1);
        if (ch === 10) return junk(k);
      }
      return this.finished ? junk(n) : more();
    };

    let i = start + 1;
    while (i < n && (buf.charCodeAt(i) === 32 || buf.charCodeAt(i) === 9)) i++;
    const nameStart = i;
    while (i < n && isTagName(buf.charCodeAt(i))) i++;
    if (i >= n) return this.finished ? junk(n) : more();
    if (i === nameStart) return resync(i);
    const name = buf.slice(nameStart, i);
    while (i < n && (buf.charCodeAt(i) === 32 || buf.charCodeAt(i) === 9)) i++;
    if (i >= n) return this.finished ? junk(n) : more();
    if (buf.charCodeAt(i) !== 34) return resync(i);
    i++;
    let value = "";
    let chunkStart = i;
    for (;;) {
      if (i >= n) return this.finished ? junk(n) : more();
      const ch = buf.charCodeAt(i);
      if (ch === 10) return resync(i); // a quoted value never spans lines
      if (ch === 92) {
        // \" and \\ are the only escapes; other backslashes are kept as written.
        if (i + 1 >= n) return this.finished ? junk(n) : more();
        const nextCh = buf.charCodeAt(i + 1);
        if (nextCh === 34 || nextCh === 92) {
          value += buf.slice(chunkStart, i) + buf[i + 1];
          i += 2;
          chunkStart = i;
          continue;
        }
      } else if (ch === 34) {
        value += buf.slice(chunkStart, i);
        i++;
        break;
      }
      i++;
    }
    while (i < n && (buf.charCodeAt(i) === 32 || buf.charCodeAt(i) === 9)) i++;
    if (i >= n) return this.finished ? junk(n) : more();
    if (buf.charCodeAt(i) !== 93) return resync(i);
    this.advance(i + 1);
    return { kind: "tag", name, value, ...at };
  }
}
