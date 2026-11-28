# 0008 · Board representations: mailbox, 0x88 and bitboards

## The idea

A chess engine spends most of its time asking two questions: "where can this piece go?" and "is this square attacked?". How you store the board decides how cheaply those questions are answered. Three classic layouts:

| | Mailbox (8x8 or 10x12) | 0x88 | Bitboards |
| --- | --- | --- | --- |
| Storage | one array slot per square holding a piece code | 128-slot array; a square is `rank * 16 + file` | 12 integers of 64 bits, one per (colour, piece type); bit `n` set means "that piece is on square `n`" |
| "Is this square on the board?" | bounds checks on file and rank (or sentinel squares around the board in 10x12) | `square & 0x88 !== 0` means off the board, one AND | not needed: shifts and masks simply fall off the edge |
| Knight moves | loop over 8 offsets, check each one | loop over 8 offsets, one AND each | `KNIGHT_ATTACKS[sq] & ~own`, one table lookup and one AND |
| Slider moves (rook, bishop, queen) | walk each ray square by square | walk each ray square by square | table lookup via magic bitboards, or fill with shifts |
| Whole-board questions ("all squares white attacks", "is the king in check?") | loop over pieces | loop over pieces | a handful of ANDs and ORs on whole boards |
| Weakness | slow loops everywhere | slow loops, but the cheapest "is it on the board" test | needs 64-bit integers; pieceAt(sq) needs a scan or a mailbox copy |

The key difference is **how much work one instruction does**. A mailbox move generator touches one square per step. A bitboard generator handles all 64 squares in one AND, so the number of instructions per node drops by an order of magnitude. That is why almost every strong engine (Stockfish, Ethereal, shakmaty in Rust) uses bitboards: perft and search speed is nodes per second, and generating moves is the hottest loop.

0x88 was the clever trick of the 32-bit era: on a 16-wide board, `square & 0x88` is non-zero exactly when you walked off an edge, and the difference of two squares uniquely encodes the direction between them, so you can test "do these two squares attack each other?" with a table lookup. It is simple and a good teaching representation, but it still processes one square at a time.

## The 64-bit problem in TypeScript

JavaScript has no `u64`. `number` is a double: integers are exact only up to 2^53, and the bitwise operators (`&`, `|`, `<<`, `>>>`) truncate to 32 bits. Options:

1. **BigInt**: correct and readable (`x << 8n`), but every operation allocates a heap value and you must mask with `& MASK64` after every left shift, because BigInts grow without bound.
2. **Two uint32 halves held in local numbers** (`lo` for squares 0 to 31, `hi` for 32 to 63): every operation is an int32 machine instruction the JIT keeps in registers. A shift across the halves needs one extra OR.
3. **Typed arrays**: `BigUint64Array` stores real 64-bit values but reading one gives you a BigInt again, so it does not remove the BigInt cost. `Uint32Array` with interleaved `lo, hi` pairs is the typed-array form of option 2: no per-value allocation and a flat memory layout that clones with `slice()`.

### What we measured

`packages/chess-core/bench/bitboard-bench.ts`, run with `pnpm --filter @kingside/chess-core bench`. Machine: Apple M4, Node v26.13.1, run twice (the runs agreed within about 6%). Each benchmark warms up for 300 ms and then runs for 1 s; every variant in a group must return the same checksum or the script throws.

Task 1: three steps of "north fill with blockers" (`x |= (x << 8) & free`) plus a popcount, over 1024 random boards.

| Representation | ns per board | Relative |
| --- | ---: | ---: |
| BigInt values in a plain `bigint[]` | 99 to 105 | 30x slower |
| `BigUint64Array` storage, BigInt math | 100 to 103 | 30x slower |
| Two uint32 halves in local numbers | 3.3 | 1x |
| `Uint32Array` interleaved pairs, in place | 3.9 to 4.0 | 1.2x |

Task 2: count knight moves for every knight on 1024 random positions (about 25% of squares occupied).

| Layout | ns per position | Relative |
| --- | ---: | ---: |
| Mailbox with 8 offsets and bounds checks | 119 to 130 | 17x slower |
| Bitboard: attack table lookup, mask own pieces, popcount | 7 to 8 | 1x |

Caveats, honestly: these are micro-benchmarks on one machine and one engine (V8). The mailbox code is a plain straightforward version, not a tuned 10x12 one; a tuned mailbox would close some of the gap, but not the order of magnitude. We did not measure Hermes or JavaScriptCore, which the mobile app will run on; the ranking should hold (BigInt allocates everywhere) but the ratios will differ. Re-run the script on a target device before trusting absolute numbers.

## How Kingside uses it

- `packages/chess-core/src/bitboard.ts` holds the bit helpers on 32-bit halves (`bit`, `popcount32`, `lsb32`, `forEachSquare`). No BigInt anywhere in the hot path.
- `board.ts` stores the 12 bitboards in one `Uint32Array(24)`: the pair for `(color, type)` starts at index `(color * 6 + type) * 2`, low half first. This is the "typed array" option, chosen over loose numbers because a Position must be a value you can clone and compare, and a flat array does both with one call.
- FEN code is not hot, so it uses `pieceAt` (scan) and `toMailbox` (expand the 12 boards to 64 slots once) instead of fighting the representation. A mailbox view is a cheap conversion when you need square-by-square access.
- The layout matches issue #73 (BigInt-free 2x32-bit pairs), #117 (Zobrist keys updated as hi/lo pairs) and a Rust `u64` mirror: the same bit numbering (a1 = 0, h8 = 63, little-endian rank-file) means a TS `(lo, hi)` pair is exactly the two halves of the Rust `u64`, so test vectors can be shared.
- Castling rights store the **rook file**, not a KQkq flag, because Chess960 puts the rooks anywhere.

## Further reading

- Chess Programming Wiki: [Bitboards](https://www.chessprogramming.org/Bitboards), [0x88](https://www.chessprogramming.org/0x88), [Mailbox](https://www.chessprogramming.org/Mailbox)
- Chess Programming Wiki: [X-FEN](https://www.chessprogramming.org/X-FEN) and [Chess960](https://www.chessprogramming.org/Chess960)
- Stockfish `bitboard.h` for what the production version of this idea looks like
