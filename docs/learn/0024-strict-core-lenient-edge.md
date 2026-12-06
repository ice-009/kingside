# 0024 · Strict core, lenient edge: repairing input without guessing

## The idea

Note [0016](0016-parsing-and-serialising-notation.md) introduced Postel's law: *be liberal in what you accept, strict in what you emit.* Applied carelessly, it causes real damage. HTML parsers that "fixed" broken markup in different ways gave us years of cross-browser bugs, and HTTP servers that accept sloppy headers in different ways enable request smuggling. Accepting sloppy input is safe only if three rules hold.

1. **One parser, two policies.** Do not write a second "forgiving" parser next to the strict one. Write one parser that finds every problem, and let a policy decide, per problem, *reject* or *repair*. Then strict mode is just "repair nothing", and the two modes can never disagree about what the input means.
2. **Repair spelling, never meaning.** A fix is safe only when the input still determines the answer. `w` written as `W` is unambiguous. A missing halfmove clock has a conventional default (0). A castling right whose rook has left the corner is a stale claim that can simply be dropped. A rank with nine squares, on the other hand, describes *some other position*: any fix would be a guess, so it stays an error. Lenient mode only ever *removes* claims (castling rights, an en passant square). It never invents one.
3. **Make repairs visible.** Every fix is recorded with the error code strict mode would have raised. The caller can log it, show "this FEN was corrected" in the UI, or count repairs per source to find the tool that writes bad data. A silent fix turns a data-quality problem into a mystery.

Two properties make this testable:

- **Output is canonical:** whatever lenient mode accepts, `toFen` writes a FEN that *strict* mode accepts.
- **Repair is idempotent:** repairing an already repaired FEN finds nothing to fix. Applying the cleaner twice is the same as applying it once. If this fails, the parser and the writer disagree somewhere.

## How Kingside uses it

- `packages/chess-core/src/fen.ts`: `parse(fen, repairs)` is the single parser. With `repairs = null` it is strict; with an array it repairs and records. `parseFen(fen, { mode })` and `repairFen(fen)` (which returns `{ position, repairs }`) are thin wrappers around it.
- Repaired: missing trailing fields (placement-only and EPD's four fields), `_` separators from Lichess URLs, `W`/`B`, bad castling letters, impossible en passant squares, numeric counters out of range (`0` as fullmove).
- Rejected even in lenient mode: any placement error, seven or more fields, and a counter that is not a number at all. The last rule catches `... w - - bm Ke2;`, an EPD line with one operation. It has exactly six fields, so without the rule `bm` would silently become "halfmove 0".
- `fen-lenient.test.ts` fuzzes 10,000 mutated FENs and checks both properties on every one. It also asserts that the mutations actually triggered repairs, because a fuzz test that never reaches the code it targets passes without proving anything.
- Default is strict. Kingside's own stored data must never need repair, and a repair there would hide a bug.

## Try it

Feed `repairFen` a FEN from a chess forum post, a Lichess analysis URL and an EPD test suite line, and read the `repairs`. Then ask: should the PGN importer use lenient mode for `[FEN]` headers, and if so, should a repaired header be a warning on the game or silent? What would you want to know when 2% of a 4M-game import was repaired?

## Further reading

- [RFC 9413, Maintaining Robust Protocols](https://www.rfc-editor.org/rfc/rfc9413) (Thomson and Schinazi; its draft was titled "The Harmful Consequences of the Robustness Principle"): when Postel's law hurts protocols.
- [Parse, don't validate](https://lexi-lambda.github.io/blog/2019/11/05/parse-don-t-validate/): the typed-result style `parseFen` already follows.
