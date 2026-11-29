# 0013 · Hashing for identity: Zobrist keys, XOR algebra and the birthday bound

## The idea

A chess position is a big structure: 12 piece sets, castling rights, an en-passant square, a side to move. The opening tree, the eval cache and the position index all need to ask "have I seen exactly this position before?" millions of times a second. Comparing structures is slow and storing them as keys is bulky. A **hash for identity** squeezes the position into one fixed-size number that is equal whenever the positions are equal and, with overwhelming probability, different when they are not.

Hashing for identity is not hashing for security. Nobody is attacking the hash; we only need equal inputs to give equal outputs and unequal inputs to rarely collide, and we need it to be very cheap to update.

## Zobrist hashing

Before the program starts, fix one random 64-bit number for every "fact" a position can contain: 12 piece kinds on 64 squares (768 numbers), 4 castling rights, 8 en-passant files, 1 side to move. That is 781 numbers. The hash of a position is the **XOR of the numbers of the facts that are true**.

```text
hash(start) = key[white rook on a1] ^ key[white knight on b1] ^ ... ^ castling keys ^ key[white to move]
```

### Why XOR

XOR (`^`) has three properties that make this work:

| Property | Meaning | What it buys |
| --- | --- | --- |
| Commutative and associative | order does not matter | the same position reached by different move orders (transpositions) gets the same hash |
| `a ^ 0 = a` | zero is "nothing" | an empty board with no rights hashes to 0 |
| `a ^ a = 0` | every key is its own inverse | the same operation adds and removes a fact |

### Why an update is O(1)

Moving a knight from g1 to f3 changes exactly two facts (the knight left g1, the knight arrived on f3) and flips the side to move:

```text
new = old ^ key[N g1] ^ key[N f3] ^ key[white to move]
```

Three XORs, whatever the size of the position. Recomputing from scratch visits every piece (about 32 at the start). A capture adds one more XOR (the captured piece), castling adds the rook's two keys, and rights changes XOR `hashCastling(before) ^ hashCastling(after)`: rights that did not change cancel. Unmaking a move is the same XORs again, because `x ^ k ^ k = x`.

Measured here (Node 26, Apple M4, an ad-hoc loop, not a committed benchmark): `hashPosition` of the start position is about **212 ns**; a tight loop doing the four key reads of a two-key delta is about **1 ns**. Treat the ratio, not the absolute numbers, as the lesson. Real `makeMove` will do more work around the hash.

### No BigInt

A 64-bit key does not fit a JavaScript number (exact integers stop at 2^53) and BigInt allocates (see 0008). So each key is two `uint32` halves, `hi` and `lo`, stored interleaved in one `Uint32Array(1562)`. XOR is bitwise, so XOR of two 64-bit values is just XOR of the two halves independently; there are no carries or shifts to worry about. That is why Zobrist hashing is an unusually good fit for the pair representation. Hot code keeps `hi`/`lo` in local variables and reads keys by index (`pieceKeyIndex`, `castlingKeyIndex`, `epKeyIndex`); the `{ hi, lo }` object (`Hash64`) is for the convenience API and results. `toBigInt()` exists for interop (Postgres bigint, Rust `u64`), `toHex()` for logs.

## Polyglot compatibility

Using the **Polyglot Random64 table** (781 numbers, published in the Polyglot book format spec) instead of fresh random numbers costs nothing and gains a lot: our keys equal those in every opening book in Polyglot format, in python-chess and in Rust's shakmaty, and the spec publishes test positions, so correctness is checkable against an outside source. The start position must hash to `463b96181691fc9c`.

The table layout: pieces at `64 * kind + square` where `kind = 2 * pieceType + isWhite` (black pawn 0, white pawn 1, ... white king 11), castling at 768 to 771 (white short, white long, black short, black long), en passant at 772 to 779 (file a to h), side to move at 780. The turn key is XORed in when **White** is to move.

### The en-passant subtlety

FEN writes an en-passant square after **every** double pawn push, even when no pawn could use it. If we hashed that square unconditionally, positions that are the same for every practical purpose would get different hashes. Play `1. e4 Nf6 2. Nc3 Ng8 3. Nb1`: the board and side to move are exactly those after `1. e4`, but the FEN after `1. e4` says `e3` and the FEN after move 3 says `-`. That is a repetition, the very thing a hash should detect, and the opening tree would split one node in two.

Polyglot's rule: hash the ep **file** only if the side to move has a pawn **beside** the pawn that just moved (so a capture is pseudo-legally possible). Whether that capture is actually legal (the capturing pawn might be pinned, or the push might have been a discovered check) is deliberately ignored: the spec calls it irrelevant, and the pseudo-legal test needs only the board, not a move generator or check detection.

Kingside implements exactly that in `epHashFile(board, turn, epSquare)`. The issue text says "a legal capture exists"; the spec says pseudo-legal, and book interoperability wins, so we follow the spec. The test vectors include a pinned capturer to pin this down.

### Chess960

Polyglot has no Chess960 specification. Kingside's choice: the right whose rook is on the **king's right** ("kingSide" in our rights) uses the Polyglot *short* key, the other the *long* key, whatever file the rook is on. Standard chess is therefore byte-for-byte Polyglot, and different 960 starts differ by their piece keys. Known gap, documented and tested: two positions that differ only in *which* rook on one side keeps the right (for example rooks on a and c, right held by `a` versus `c`) hash equal. Exact search verifies candidates, so this costs a rare wasted check, never a wrong answer.

## Collisions: the birthday bound

With `n` distinct positions and `N = 2^64` possible hashes, the chance that **some** pair collides is about `1 - exp(-n^2 / 2N)`, which for small values is `n^2 / 2^65`. It grows with the *square* of n because there are n(n-1)/2 pairs. Numbers for 64-bit keys:

| Distinct positions n | P(any collision) |
| --- | --- |
| 1 million | 2.7 x 10^-8 (about 1 in 37 million) |
| 50 million | 6.8 x 10^-5 |
| 100 million | 2.7 x 10^-4 |
| 1 billion | 2.7% |
| 5.1 billion | 50% (the "birthday" point, `sqrt(2 ln2 x 2^64)`) |
| 10 billion | 93% |

Two different questions hide here, and mixing them up is the commonest mistake:

1. **Any collision anywhere among n items** (the table above). This is the right number for a global statement like "the database has a colliding pair".
2. **One lookup being wrong.** A query for one position can only collide with one of the other n - 1, so the chance is about `n / 2^64`: for n = 10^9 that is `5.4 x 10^-11`. A single lookup is essentially never wrong even when the database as a whole probably contains a colliding pair somewhere.

What a collision costs depends on the use. For the **eval cache** a collision returns the wrong score for a position, so engines usually store a few check bits or the full key and accept the residual risk. For the **position index**, a collision adds a wrong game to a posting list; exact position search then replays the game to verify, so the failure mode is a wasted check, not a wrong answer. Design the verification step to match the probability and the damage.

Our test corpus has 31 positions and 960 Chess960 starts (about 988 distinct); the probability of a collision among them is about 3 x 10^-14 and the test asserts none. That is a regression check on the table and code; the large-sample measurement is in "Collisions, measured" below.

## How a hash becomes a key in Kingside

- **Position index** (epic #2): the RocksDB keys are `pos:{hash}` and `tree:{hash}:{source}:{ratingBand}`. The hash is the *primary key* of "all games that reached this position". A query is FEN -> `parseFen` -> `hashPosition` -> point read.
- **Eval cache**: engine evaluation keyed by position hash (`ARCHITECTURE.md`), shared by all users. Many users analysing the same opening position hit the same entry.
- **Opening tree**: transpositions merge for free because the key ignores move order.
- **Text and column forms**: `toHex()` gives the canonical 16-lowercase-hex-digit string for APIs and logs (the README's example `823c9b50fd114196` is the position after 1. e4). Postgres has no unsigned 64-bit type, so a `bigint` column stores `BigInt.asIntN(64, toBigInt(h))`; the hex string is the stable interchange form and compares byte-wise like the bits do.
- **Not in the key**: the halfmove clock and move number. Two games reaching the same board with different clocks are the same *position* for the opening tree. If a feature needs the fifty-move distance (draw detection in search), it carries the clock separately: `GameState` does, through `position.halfmoveClock`.
- **Cross-language**: the Rust position-index service (#130) must compute the same hash. `packages/chess-core/test-vectors/zobrist.json` holds the spec keys, the FEN corpus, all 960 starts and en-passant edge cases, generated by an independent big-integer implementation of the spec rather than by the TypeScript code, so both languages are checked against a third party.

## Incremental hashing in practice

The O(1) update described above is easy to state and fiddly to get right. What `makeInto` (movegen.ts) XORs into the parent's hash for one move:

| What changed | Keys XORed in |
| --- | --- |
| side to move | the "White to move" key, every ply |
| the moving piece | its key on `from` and on `to` (the promoted piece's key on `to` for a promotion) |
| a capture | the captured piece's key on `to` (for en passant, on the square *behind* `to`) |
| castling | king and rook, each on its old and new square |
| a castling right lost | that right's key (a lost right is toggled off) |
| the old en-passant file, if it was hashed | its key (turns it off) |
| the new en-passant file, if hashed | its key (turns it on) |

Each line is an application of `a ^ a = 0`: a fact that stops being true is XORed out with the very key that XORed it in. The en-passant rows use `epHashFileAt` (the Polyglot rule from above) before and after, so a double push with no neighbouring pawn changes nothing.

**Where the hash lives.** Two options were weighed: a `hash` field on `Position`, or a wrapper. A field is stale the moment someone writes `{ ...position, turn }`, and `Position` is built by hand in many places (FEN parsing, tests), so every one would have to remember to recompute. Kingside keeps `Position` a plain value and adds `GameState = { position, hash, history }`. `playMove(state, move)` returns the next state with the hash carried by `makeMoveHashed`; `gameFromPosition(position)` hashes once from scratch to start. Anything not tracking a game (FEN tools, the opening tree) never pays for it.

**Opt-in tracking.** `SearchStack` maintains hashes only when `setHash` was called on the root (`trackHash`). Perft never reads a hash, so it pays nothing: before and after the change, perft runs at the same speed (about 16 M leaf makes/s). Tracking itself costs about 20 ns per make (roughly 12 M versus 16.5 M leaf makes/s with generation in the loop), the price of a real search that wants to hash every node.

**The test that proves it.** The incremental hash must equal `hashPosition` after every move. `game.test.ts` plays random games from the perft positions (castling, en passant, promotions, Chess960 starts) for over 100,000 plies, and walks all 99,949 nodes of kiwipete to depth 3, comparing the two every time. Any missed key shows up as a mismatch within a few games. The incremental path is a classic place for a bug that only shows up in one move type, which is why the corpus is chosen to hit them all.

### Detecting repetition

The rule: a position that occurs three times (same pieces, same side to move, same castling rights, same en-passant possibilities) lets a player claim a draw; five times is an automatic draw. The position is the same thing the hash identifies, so the hash is the natural fingerprint.

**Why a history of hashes.** A position knows nothing about how it was reached. To say "this has happened before" we must remember the earlier positions, and comparing 64-bit numbers is far cheaper than comparing boards, so `GameState.history` holds the hashes of earlier positions.

**Why only since the last irreversible move.** A pawn move cannot be undone, and neither can a capture: afterwards there are fewer pieces or the pawn structure differs for good. So no position before the last capture or pawn move can ever equal a later one. The halfmove clock counts the plies since that move, so it is exactly the length of the window worth remembering: `playMove` empties the history on a capture or pawn move and never keeps more than `halfmoveClock` entries. Without this the history of a long game would grow forever and every check would scan all of it; with it the list is at most 100 or so entries (the fifty-move rule ends the game anyway) and usually a handful.

**Why check every second entry.** The side to move alternates each ply, and the side to move is part of the position, so an earlier position can only match the current one if it is an even number of plies back. `countRepetitions` therefore looks at distances 2, 4, 6, and so on, halving the work again.

**What counts as the same position.** The hash already separates positions that differ in castling rights or en-passant possibility, because those are hashed: the same board with White's kingside right gone is a different position, and the first time it arises is not a repetition of the same board with the right intact (a test cycles a rook out and back to prove it). One subtlety: Polyglot hashes the en-passant file when a pawn merely stands next to the pushed pawn, but FIDE (article 9.2) counts the right only if the capture is *legal*. They differ when the capturing pawn is pinned. `repetitionKey` removes the file from the key in that rare case (checking legality only when a file was hashed), so the history uses the FIDE meaning while `GameState.hash` stays Polyglot-compatible for books and indexes.

**gameStatus.** `gameStatus(position, history)` reports `fivefold_repetition` and `seventy_five_move` (automatic, the game is over), then `threefold_repetition` and `fifty_move` (claimable: the status says a draw is available). Checkmate and stalemate still win over every draw rule, because a mate on the 150th ply is still a mate. Without a history it cannot see repetitions, which is why the second argument exists.

### Collisions, measured

`bench/hash-collisions.ts` (`pnpm --filter @kingside/chess-core hash:collisions 20000000`) plays random games and records the incremental hash after every move. It also fingerprints the exact state of every position (pieces, side to move, castling rights, the hashed en-passant file) with an independent 128-bit hash, and counts distinct fingerprints against distinct 64-bit hashes; each missing hash would be a collision. Sample: **20,000,000 positions** from 107,725 random games (200 plies at most, six standard perft positions as starts; Chess960 is excluded because of its documented castling-right gap), of which **19,388,530 were distinct**. Result: **0 collisions**; the birthday estimate for that many positions is `n^2 / 2^65 = 1.0 x 10^-5`, so zero is exactly what the maths predicts. That is evidence the table and the incremental updates are sound, not a proof about a billion-position database, where the table above still applies: at 10^9 positions expect a colliding pair somewhere (2.7%), and design the verification step accordingly.

## Where the code is

- `packages/chess-core/src/zobrist-keys.ts`: the 781-word table with its source link.
- `packages/chess-core/src/zobrist.ts`: `hashPosition`, the XOR-delta helpers `hashPiece`, `hashCastling`, `hashEpFile`, `hashSide`, `epHashFile`, text and BigInt conversions.
- `packages/chess-core/test-vectors/zobrist.json`, `src/zobrist.test.ts`.
- `packages/chess-core/src/movegen.ts` (`hashInto`, `makeMoveHashed`), `src/game.ts` (`GameState`, `playMove`, repetition counting), `src/rules.ts` (`gameStatus`), `src/game.test.ts` and `bench/hash-collisions.ts`: see "Incremental hashing in practice" below.

## Try it

Apply `hashPiece` for a king move by hand on the start position minus a piece and confirm it equals `hashPosition` of the resulting position (the test "walks the spec's move sequences" does this for seven plies). Then ask: if the table had only 32-bit keys, at what number of positions would a collision become more likely than not? (Answer: about 77,000.)

## Further reading

- Polyglot book format: <http://hgm.nubati.net/book_format.html> (Random64 table and test keys)
- Chess Programming Wiki: [Zobrist Hashing](https://www.chessprogramming.org/Zobrist_Hashing) and [Polyglot](https://www.chessprogramming.org/PolyGlot)
- A. L. Zobrist, "A New Hashing Method with Application for Game Playing" (1970)
- Wikipedia: [Birthday problem](https://en.wikipedia.org/wiki/Birthday_problem), approximations section
