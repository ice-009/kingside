# 9. One chess specification, two implementations: chess-core (TypeScript) and shakmaty (Rust)

- Status: Proposed
- Date: 2026-12-05

## Context

Chess rules run in two places in Kingside:

- **Clients** (web, desktop, mobile) use `packages/chess-core`, our TypeScript library: FEN, legal moves, SAN, PGN, the immutable game tree, Zobrist hashing. It has 734 tests.
- **Rust services** (`services/ingest`, `services/position-index`) replay millions of games, hash every position and store each move compactly. The #92 benchmark already uses [shakmaty](https://crates.io/crates/shakmaty) 0.30.2 for this.

The two sides must agree **bit for bit** on four things, or the product breaks silently:

| Must agree on | What breaks if they differ |
| --- | --- |
| The position key (a 64-bit Zobrist hash) | The web app asks the index for a position and gets no games, with no error |
| Legal-move order | A game stored as move indices (#111) decodes to different moves |
| Legal moves and perft | Games that one side accepts, the other rejects |
| FEN meaning (castling notations, en passant, what counts as valid) | The same text means two positions |

Issue #123 asked which of three shapes to use. (a) Keep TypeScript chess-core in the clients, use shakmaty in Rust, and prove agreement with shared test vectors. (b) Compile shakmaty to WASM and use it from TypeScript, so there is one implementation. (c) Port chess-core to Rust ourselves.

## What we measured

The spike is in [`spikes/0123-chess-core-parity/`](../../spikes/0123-chess-core-parity/README.md). It contains a Rust crate built both natively and for `wasm32-unknown-unknown` with hand-written exports (no wasm-bindgen, so the numbers include the real cost of copying data across the JS/WASM boundary), and a Node script that runs chess-core and the WASM build side by side.

Setup: Apple M4, 16 GiB, Node 26.13.1, Rust 1.100.0, `opt-level = 3`, fat LTO. Sample: the first 10,000 games of `lichess_elite_2021-06` (810,451 plies). Each number is one run. A second run was within 2%.

| Task | chess-core (TS, Node) | shakmaty (WASM in Node) | shakmaty (native) |
| --- | ---: | ---: | ---: |
| perft, start position, depth 5 (4,865,609 nodes) | 92 ms | 25 ms | 11 ms |
| perft, Kiwipete, depth 4 (4,085,603 nodes) | 66 ms | 18 ms | 10 ms |
| 10,000 games: parse PGN, find each move's canonical index, hash every position | 7,562 ms (5,876 `parsePgn` + 1,686 replay) | 704 ms | 521 ms |
| 100,000 "UI-sized" calls: parse a FEN, generate legal moves | 174 ms (1.7 µs/call) | 50 ms (0.5 µs/call, FEN copied in) | 16 ms |
| Download size of the chess code | 22 KiB gzip (47 KiB minified: FEN, moves, SAN, hash, `parsePgn`) | 79 KiB gzip (826 KiB raw, of which 694 KiB is shakmaty's magic-bitboard attack table) | n/a |
| Cold start in a fresh process (load + first call) | 9.7 ms | 0.9 ms | n/a |

**Parity on real data.** The spike folds every canonical move index and every position key of all 810,451 plies into one 64-bit checksum. TypeScript and WASM produce the same value (`7b64d72d94cb0a77`). The Rust checker also passes every shared vector file (below) and all 960 Chess960 start hashes in `packages/chess-core/test-vectors/zobrist.json`.

**How to read these numbers.**

- The PGN row does not compare like with like. `parsePgn` builds Kingside's full immutable game tree, with ids, comment slots and a hex hash per node. pgn-reader only streams SAN tokens to a visitor. The row shows that chess-core's PGN parser is slow for bulk work (about 1,700 games/s; filed as #391). It does not show that TypeScript is ten times slower at chess.
- Cold start was measured in Node, which strips TypeScript types at load time and already has the `.wasm` bytes in memory. A browser instead pays download plus compile, so this row is not a browser prediction.
- Not measured: mobile WebViews. Neither engine is the slow part of the UI, and the decision below does not depend on it.

## Decision

**Option (a): two implementations, one specification.**

- Clients keep `packages/chess-core`.
- Rust services use shakmaty, always through one thin crate, `crates/kingside-chess` (#390). That crate adds Kingside's conventions on top: the canonical move order, move indices and the position key.
- The **specification** is [`test-vectors/README.md`](../../test-vectors/README.md) plus the vector files next to it. Both languages test against the same files (CI wiring: #130). When the two implementations disagree, the spec decides. Neither implementation is the reference for the other.

Why not (b), shakmaty compiled to WASM in the clients:

1. **The speed gap does not matter where TypeScript runs.** A UI call takes 1.7 µs in TypeScript, about a thousand times less than one animation frame. Review spends its time in Stockfish, not in move generation. The bulk work (ingest, indexing) already runs natively in Rust.
2. **The data model would get worse.** chess-core hands out plain immutable objects. React state, the game tree's structural sharing ([note 0017](../learn/0017-persistent-data-structures.md)) and the review UI rely on that. With a WASM core, positions would live in linear memory behind handles: every read is a copy or a boundary crossing, memory must be freed by hand, and startup becomes asynchronous.
3. **It is a bigger download for less code.** 79 KiB against 22 KiB gzip, and the WASM build still lacks SAN writing, the game tree and PGN comments, which we would have to rebuild around it.
4. **It adds a licence holder.** Shipping shakmaty inside the apps adds one more GPL copyright holder to the App Store question in [ADR 0005](0005-app-store-distribution.md) (the Stockfish side of that is #361). This is manageable, but it is a cost with no matching benefit.

Why not (c), our own Rust port: it would be a third implementation of the same rules, with less testing behind it than shakmaty, which is mature and is maintained by a Lichess developer. The spike shows shakmaty already agrees with chess-core on everything we checked.

### The specification, in short

The full text with file formats is in `test-vectors/README.md`. These rules were implicit before this spike. Writing them down is the main output of this ADR.

1. **Squares** are numbered a1 = 0, b1 = 1, ..., h8 = 63.
2. **Castling** is written as the king taking its own rook (`e1h1`, the `UCI_Chess960` form). This is the only notation that is unambiguous in Chess960.
3. **Canonical move order**: sort the legal moves by `key = (from * 64 + to) * 8 + promotion`, where promotion is 0 none, 1 knight, 2 bishop, 3 rook, 4 queen. The order of either move generator no longer matters; both only have to produce the same *set* of moves. This answers the open question in #111 ("ordering must match shakmaty's").
4. **Move index**: a move's position in the canonical list. It always fits in one byte: no legal position has more than 218 legal moves, and the most seen in the 810,451 real plies was 79.
5. **Two hashes, two names.**
   - The `polyglot` key follows the Polyglot book spec and counts en passant if an enemy pawn stands next to the pawn that just moved. It exists for opening-book interop. TypeScript: `hashPosition(p)`. Rust: `zobrist_hash::<Zobrist64>(EnPassantMode::PseudoLegal)`.
   - The **position key** follows FIDE rule 9.2 and counts en passant only if the capture is legal. The position index, repetition detection and deduplication all use it. TypeScript: `repetitionKey(p, hashPosition(p))`. Rust: `zobrist_hash::<Zobrist64>(EnPassantMode::Legal)`.
   - The two differ only when the capturing pawn is pinned: 2 of the 820,451 positions in the sample. That is rare, and it is exactly the kind of difference that turns into a search miss nobody can explain. Before this ADR, the agreement between the TS repetition key and the Rust index key was a coincidence of two separate choices. It is now a rule with test vectors.
6. **Chess960 castling rights** are hashed by side (the Polyglot short or long key), not by the rook's file.
7. **Validity.** chess-core's `parseFen` accepts positions that are well-formed but unreachable, and leaves the judgement to `isValid()`. shakmaty cannot even represent a position where the side *not* to move is in check. Rule: anything sent to a Rust service must pass `isValid()`. The `fen` vectors record `valid`, and both sides must agree on it.

### Licence check

shakmaty and pgn-reader are GPL-3.0-or-later. Section 13 of both GPLv3 and AGPLv3 permits combining them with AGPL-3.0 code, and `deny.toml` already allows both licences. Under this decision they run only in our Rust services and are never shipped inside an app bundle, so the [ADR 0005](0005-app-store-distribution.md) question does not grow.

## Consequences

- Each side stays idiomatic: Rust gets a mature, fast move generator, and TypeScript keeps plain data.
- **The cost is two implementations.** Every change to the semantics (a new hash input, a variant, a different order) means editing the spec, regenerating the vectors and passing both suites. That is slower than editing one library, on purpose: a silent divergence costs far more.
- The vectors are anchored to sources outside both implementations: the 9 keys published in the Polyglot spec, published perft counts, and `zobrist.json`, which an independent big-integer implementation produced. A bug that both implementations share can still pass, but only if it also matches those references.
- The WASM option stays open for one narrow case. If a client feature ever needs bulk throughput (for example, searching a 100,000-game personal database in a worker), `kingside-chess` can be built to WASM for that worker alone. The spike shows it agrees bit for bit.
- chess-core's PGN throughput is now a known problem for browser imports: #391.

### Follow-ups

- #390: create `crates/kingside-chess` and move the position-index bench onto it. Estimate S.
- #130: CI runs the TypeScript and Rust vector suites on every PR. This ADR delivers the format and the first files; #130 adds the CI job, the 100k-game corpus and the migration of `packages/chess-core/test-vectors/zobrist.json` into `test-vectors/`.
- #111: the canonical order and the one-byte index are settled here. #111 now only defines the container format (header, result, version byte) and adds golden `encoded` vectors.
- #391: speed up `parsePgn`.
