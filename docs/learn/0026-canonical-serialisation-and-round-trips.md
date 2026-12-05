# 0026 · Canonical serialisation and round-trip testing

## The idea

A *serialiser* turns an in-memory value into bytes. Most formats allow many spellings of the same value: JSON lets you order keys any way you like, and PGN accepts `1.e4`, `1. e4` and `1. e4 {a  b}` for the same game. A serialiser is **canonical** when it always picks the same spelling for the same content, so its output depends on the content alone. It never depends on a timestamp, a random number, a hash map's iteration order or the editing history that produced the value.

Canonical output is what makes bytes usable as a stand-in for content:

- **Diffs:** re-exporting an unchanged database gives zero changed lines, and one new comment gives one changed line. A serialiser that reorders tags on every run makes every diff noise.
- **Caching and build systems:** a cache keyed on output bytes (Turborepo's task hashes, a CDN's ETag) only hits if equal inputs give equal bytes. One non-deterministic byte means a cache miss every time ([0001](0001-monorepo-build-graph.md)).
- **Content hashing:** deduplicating games, signing a payload or content-addressed storage (Git objects, IPFS) all hash bytes. Two spellings of one game would get two hashes ([0013](0013-hashing-for-identity.md)).

Canonical output needs a test you can trust, and the standard one is the **round trip**. If `parse` reads text and `write` writes it back, then `parse(write(v))` should give `v` again. Two details make the test honest:

1. **Define "equal" on purpose.** Byte equality with the original file is too strict, because the original may use a sloppy spelling. Structural `deepEqual` can be too strict as well, because it compares internal ids, or too loose, because it compares only the mainline. Write a comparator that states what content survives the format, and test the comparator itself: it must report every kind of difference it claims to detect.
2. **Test the fixed point, not just one trip.** The first `write` may normalise (collapse whitespace, fill in defaults). From then on nothing may change: `write(parse(write(v)))` must equal `write(v)` byte for byte. In other words `parse ∘ write` is *idempotent*. If a second trip still changes something, the reader and the writer disagree about some input.

Hand-picked examples miss the corners, so generate random values from a **seeded** PRNG. With the seed in the failure message, any failure can be reproduced exactly.

## How Kingside uses it

- `packages/chess-core/src/pgn/writer.ts`: `writePgn(game, options)` is canonical. The tag order is fixed (Seven Tag Roster, then `Variant`/`SetUp`/`FEN` derived from the start position, then the rest in source order). Comment whitespace collapses to single spaces, commands are written in one fixed order, and line breaks fall only between tokens. The output has no clock and no randomness, so the same game gives the same bytes.
- `packages/chess-core/src/pgn/equal.ts`: `gameContentDiff(a, b)` is the written-down definition of "same game". It compares moves, tree shape, comments up to whitespace, NAGs, clocks, evals, the set of shapes, headers without placeholders and the start position. It ignores node ids and hashes. `equal.test.ts` checks that it catches every kind of difference.
- `writer.test.ts` round-trips every parser fixture, pins seven golden files and checks byte-identical output. `writer.property.test.ts` round-trips 300 seeded random trees with variations, Chess960 and FEN starts, and comments full of `}`, `[Event "` and `;`. It checks both properties: exact content for trees PGN can represent, and idempotence for any tree.
- An independent implementation is a second oracle. `packages/chess-core/scripts/validate-pgn-python-chess.py` checks that python-chess reads the golden files without errors.

## Further reading

- [RFC 8785, JSON Canonicalization Scheme](https://www.rfc-editor.org/rfc/rfc8785): what it takes to make a flexible format canonical so it can be signed.
- [Reproducible Builds](https://reproducible-builds.org/docs/): the same discipline applied to whole build outputs (timestamps, file order, locale).
- [Hypothesis: round-trip properties](https://hypothesis.works/articles/encode-decode-invariant/): the encode/decode invariant as the first property test to write.
