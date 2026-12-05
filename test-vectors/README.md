# Shared chess test vectors (format version 1)

These files are the **specification** that the TypeScript chess-core and the Rust `kingside-chess` crate must both satisfy, bit for bit ([ADR 0009](../docs/adr/0009-one-chess-spec-two-implementations.md)). When the two implementations disagree, these files decide.

## Conventions used by every file

- **NDJSON**: one JSON object per line, UTF-8, LF line endings. Every line in a file has the same fields. Readers must ignore fields they do not know.
- **Squares**: a1 = 0, b1 = 1, ..., h8 = 63 (`square = rank * 8 + file`).
- **FEN**: X-FEN castling letters by default. Inputs may also be Shredder-FEN.
- **Moves**: UCI. Castling is always king-takes-own-rook (`e1h1`, the `UCI_Chess960` form), in standard games too.
- **Hashes**: 64-bit, written as 16 lowercase hex digits.

## The rules

### Canonical move order

Sort the legal moves of a position by

```text
key = (from * 64 + to) * 8 + promotion        promotion: 0 none, 1 knight, 2 bishop, 3 rook, 4 queen
```

ascending. For castling, `to` is the rook's square. Keys are unique within a position. The order a move generator produces does not matter; only the set of moves must be equal.

### Move index

A move's 0-based position in the canonical list. A legal position has at most 218 legal moves, so an index always fits in one byte. `encoded` fields are these bytes in hex, two digits per move.

### Two hash flavours

Both are Polyglot Zobrist hashes with the Polyglot key table. The only difference is when the en passant file is included:

| Name | En passant file is hashed when | Used for |
| --- | --- | --- |
| `polyglot` | a pawn of the side to move stands next to the pawn that just double-pushed (pseudo-legal) | opening books (Polyglot interop) |
| `legal` (the **position key**) | an en passant capture is legal (FIDE rule 9.2) | position index, repetition, deduplication |

Chess960 castling rights are hashed by side: the right on the king's right uses Polyglot's short-castling key, the other the long one, wherever the rook stands.

### Validity

`valid` means reachable in a legal game. Each side has exactly one king, the kings do not touch, the side not to move is not in check, there are at most two checkers, and there are no more promoted pieces than missing pawns. Implementations may refuse to build invalid positions (shakmaty refuses those where the side not to move is in check). Only valid positions may be sent to a Rust service.

## Files

| File | One line is | Fields |
| --- | --- | --- |
| `perft.ndjson` | a perft test position | `name`, `fen`, `chess960`, `nodes` (leaf counts for depth 1, 2, ...), `ci_depth` (deepest depth to run in CI) |
| `fen.ndjson` | one position, three spellings | `input`, `xfen`, `shredder` (all three must parse to the same position), `valid` |
| `zobrist.ndjson` | one position's hashes | `name`, `fen`, `polyglot`, `legal` |
| `legal-moves.ndjson` | one position's legal moves | `fen`, `moves` (UCI, in canonical order) |
| `games.ndjson` | one game, ply by ply | `id`, `chess960`, `fen` (start), `uci`, `index` (canonical index of each move), `legal` (position key of the start and of every position after a move), `encoded` |

Where the expected values come from, so that neither implementation is the only witness:

- `perft` counts are the published reference counts (Chess Programming Wiki and the Chess960 perft suite), copied from `packages/chess-core/src/perft-positions.ts`.
- `zobrist` rows named `polyglot spec: ...`, the `enPassant` cases and the corpus keys come from `packages/chess-core/test-vectors/zobrist.json`, which an independent big-integer implementation of the Polyglot spec produced. The generator refuses to write a file if chess-core disagrees with them.
- Everything else (canonical lists, indices, games, the `legal` flavour) is produced by chess-core and checked independently by shakmaty (`spikes/0123-chess-core-parity`).

## Regenerating

```sh
node test-vectors/generate.ts                     # from the repo root; deterministic, no timestamps
cd spikes/0123-chess-core-parity/rust && cargo run --release -- vectors ../../../test-vectors ../../../packages/chess-core/test-vectors/zobrist.json
```

Regenerate only when a rule above changes on purpose. That is a format change: bump the version in this file's title, say why in the PR, and expect both implementations' tests to change in the same PR.
