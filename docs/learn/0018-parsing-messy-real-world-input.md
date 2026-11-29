# 0018 · Parsing messy real-world input: lexer vs parser, recursive descent, error recovery, fuzzing

## The idea

A parser for a *specification* and a parser for *the files people actually have* are different programs. The PGN standard fits on a few pages. The PGN files on the internet come from forty tools, a hundred bugs and thirty years of hand editing: missing results, a byte-order mark, Windows line endings, a forgotten `}`, a move that was never legal. A database that rejects the whole 2 GB file because game 41,317 has a typo is useless, so the design question is never "does it accept valid input" but "what does it do with each kind of bad input".

## Lexer vs parser

Split the work in two, because the two halves fail differently.

- The **lexer** (`src/pgn/lexer.ts`) turns characters into tokens: tag pair, `{comment}`, move, `$14`, `(`, `)`, result. It has no memory of nesting and no knowledge of chess. Its job is to make every possible input *tokenisable*: anything it cannot read becomes a `junk` token instead of an exception.
- The **parser** (`src/pgn/parser.ts`) gives tokens their structure: which move a comment belongs to, what a `(` is an alternative to, whether a move is legal.

Why split: each half is small enough to test exhaustively, the lexer can be fed in chunks (so the streaming reader of #106 reuses it unchanged), and "this byte is weird" and "this move is illegal" become different error codes with different recovery.

## Recursive descent for nested variations

`1. e4 e5 (1... c5 2. Nf3 (2. c3) 2... d6) 2. Nf3` is a grammar with parentheses nested to any depth. The natural parser mirrors the grammar: a function `line()` reads moves, and when it meets `(` it *calls itself* for the variation and returns when it meets `)`. The call stack is the stack of open variations; no explicit stack is needed. One subtlety makes it interesting: a variation is an alternative to the move *just played*, so it starts from that move's **parent**. `line()` therefore remembers `prev` (the node before the last move) as well as `cur`.

The risk of recursion is the call stack: `((((((...` 100,000 deep would crash a naive parser. Kingside caps nesting at 128 and reports `variation-too-deep`. Any recursive parser needs this limit.

## Error recovery: do not fail the file

A parser can answer a bad input in four ways, from worst to best for a database:

1. Throw: one bad game kills the import.
2. Return one error for the file: same problem, politely.
3. Return an error *per game*, others unaffected (`Result<Game, PgnError>[]`).
4. Return the usable part of the damaged game too, plus a diagnostic.

Kingside does 3 and 4. A bad move in the mainline keeps the game up to that move, still finds the result token (so the partial game is filed under the right result) and reports line, column and game index. A bad move inside a variation drops only that variation, because the mainline is independent of it. A bad `[FEN]` or an unsupported `[Variant]` makes that one game an `err`: the moves cannot be interpreted without the start position. A strict mode turns every bad move into an `err` for callers who prefer all-or-nothing.

**Synchronisation points** are the heart of recovery: places where the parser can safely restart. In PGN that is a tag pair at the start of a line. The lexer even uses it inside comments: an unterminated `{` would otherwise swallow every following game, so a line that looks like `[Name "` ends the comment (and reports it). Heuristics like this are the difference between losing one game and losing a file.

## Postel's law and its limits

"Be conservative in what you send, liberal in what you accept." Kingside's reader accepts `0-0`, `e8Q`, `1.e4`, `½-½`, a missing result, `+/-` written as text, a Latin-1 byte file, CRLF and a BOM. Its future writer (#100) will emit one canonical spelling.

The limits are real. Every leniency is a guess, and guesses can be wrong or become a de-facto standard nobody can remove. Rules Kingside follows: be lenient only where there is **one obvious meaning** (`0-0` can only be castling), never silently (every repair that loses or alters something becomes a diagnostic, and malformed `[%clk]` values stay in the comment text instead of vanishing), and **never lenient about legality** (an illegal move is an error, never "fixed"). The `[Event "a "b" c"]` tag it cannot read confidently becomes a `junk` token, not a guess.

## Fuzzing and property tests: the main defence

Hand-written tests only cover the breakage you have already imagined. Real input finds the rest, so the tests also generate it:

- **Round-trip property**: generate random legal games with the move generator, write them as PGN in three layouts, parse them, and demand the same mainline. A failure names the game index, and the seed is fixed, so it reproduces.
- **Chunking property**: the same text split into chunks of 1, 13, 100 or 4096 characters must produce identical games. This is what makes the lexer safe for #106.
- **Fuzz properties**: random garbage, and real games with 1 to 5 random character edits followed by a pristine game. Invariants: never throws; diagnostics have valid positions; the pristine game is always read correctly.

The fuzz test found two real bugs while this was written: a stray `<` that skipped to the end of the file, and the unterminated-comment case above. Both were invisible to the hand-written fixtures.

## Where Kingside uses it

- `src/pgn/lexer.ts`: pull-based, chunk-aware tokenizer; character-class table instead of regexes on the hot path; no backtracking, so cost is linear in the input.
- `src/pgn/parser.ts`: `PgnReader` (tokens to one token list per game, the streaming seam), `buildGame` and `line()` (recursive descent building the immutable tree through `addMove`, `setComment`, ...).
- `src/pgn/commands.ts`: the `[%clk]`, `[%eval]`, `[%cal]`, `[%csl]` sub-language inside comments, plus a serialiser for it.
- `test-vectors/pgn/*.pgn` and `src/pgn/*.test.ts`: fixture corpus, chunking, and fuzz tests.

## Try it

Take `test-vectors/pgn/bad-san.pgn`, break a different spot (delete a `)`; delete a `}`), run `parsePgn` and read `diagnostics`. Predict first which games survive.

## Further reading

- PGN specification: <https://www.saremba.de/chessgml/standards/pgn/pgn-complete.htm> (section 8 movetext, section 7 import/export format)
- Robert Nystrom, *Crafting Interpreters*, chapters on scanning and recursive descent: <https://craftinginterpreters.com/>
- Jon Postel's law and the Hyrum/robustness-principle critiques: <https://datatracker.ietf.org/doc/html/draft-iab-protocol-maintenance>
- Property-based testing: <https://fast-check.dev/docs/introduction/>
