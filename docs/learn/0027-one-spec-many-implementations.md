# 0027 · One spec, many implementations: conformance vectors and canonical order

## The idea

When two programs must compute the same thing (a browser and a server, a TypeScript library and a Rust crate, two versions of one service during a migration), they drift. Code review rarely catches it, because each side looks correct on its own. The standard tool is a **conformance suite**: a shared set of inputs and expected outputs, kept outside both implementations, that every implementation must pass. JavaScript engines use [test262](https://github.com/tc39/test262), browsers share the [web-platform-tests](https://web-platform-tests.org/), and Kingside has `test-vectors/`.

Four ideas make it work:

1. **The spec is the data, not either program.** If TypeScript generates the vectors and Rust checks them, a bug in TypeScript becomes "the spec". So anchor the vectors to outside references wherever possible: published perft counts, the keys printed in the Polyglot spec, values from an independent implementation. Then neither side is the only witness. This is the *oracle problem*: a test is only as good as the source of its expected values.
2. **Remove implementation-defined order by sorting.** Two move generators produce the same moves in different orders, and both are correct. If a stored format depends on that order (a move stored as "index 7 in the list"), each side would need to copy the other's internals. Defining a canonical order (`(from * 64 + to) * 8 + promotion`) turns "same order" into "same set". Each side can then generate however it likes and sort. The same trick makes JSON comparable by sorting its keys, and makes builds reproducible by sorting file lists.
3. **Name every decision that was implicit.** The spike found two Zobrist hash flavours that differ only when an en passant capture is pinned: 2 positions in 820k. TypeScript and the Rust index agreed only because two people happened to choose the same one. A suite can test a rule only once it is written down.
4. **Fold big outputs into a checksum.** To compare 810k plies across languages you do not need 810k assertions. Fold every value into one 64-bit number (`acc = (acc ^ value) * prime`) on both sides and compare the two numbers. The fold is order-sensitive, so a swapped pair fails too. When the checksums disagree, the small vector files tell you where.

The cost is real: every semantic change now means editing the spec, regenerating the vectors and fixing two implementations in one PR. That friction is the point. A deliberate change gets made deliberately, and an accidental one fails CI.

## How Kingside uses it

- `test-vectors/README.md` is the written spec (squares, castling notation, canonical order, the two hash flavours, validity). The `*.ndjson` files are examples of it.
- `test-vectors/generate.ts` writes them from chess-core and refuses to run if chess-core disagrees with the external Polyglot keys.
- `spikes/0123-chess-core-parity/rust` checks every file with shakmaty, and replays 10,000 real games in both languages to compare checksums.
- [ADR 0009](../adr/0009-one-chess-spec-two-implementations.md) records why Kingside keeps two implementations instead of compiling one to WASM. #130 will run both suites in CI.

## Try it

Change `canonicalKey` in `test-vectors/generate.ts` to sort promotions in a different order (queen first), regenerate, and run the Rust checker. Which categories fail, and which still pass? Why does `perft.ndjson` not care? Then think: if Kingside had stored a million games before this change, what would you need besides new code?

## Further reading

- [test262](https://github.com/tc39/test262): the conformance suite every JavaScript engine runs.
- Chess Programming Wiki, [Perft results](https://www.chessprogramming.org/Perft_Results): the reference numbers this suite borrows.
