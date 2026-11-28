# 0012 · Move generation, pins and perft

## The idea

A move generator answers one question: "which moves may this side legally play?" Everything else in a chess library (SAN, PGN replay, the one-byte-per-move game encoding, engines, puzzles) is built on that answer, so it must be both **exactly right** and **fast**. This note covers how Kingside does it and how we know it is right.

### Pseudo-legal vs legal generation

- **Pseudo-legal**: generate every move the pieces can geometrically make, then play each one and throw it away if our king is left attacked. Simple, and the standard approach in engines that search millions of positions where most moves get pruned before they are made.
- **Legal**: work out up front which moves cannot be legal, and never produce them. Kingside does this, because a library is asked for the *full* list (UI highlights, the one-byte-per-move encoding, PGN validation), so every pseudo-legal move would have to be tested anyway.

Legal generation needs three pieces of information, computed once per position:

1. **Checkers**: the enemy pieces attacking our king, found by "reverse lookup": a knight attacks the king's square exactly where a knight *on the king's square* would attack. Zero checkers: any move may be fine. One: the move must capture the checker or land on a square between it and the king (a *block*), or the king moves. Two (double check): only the king can move.
2. **Pinned pieces**: for each enemy rook, bishop or queen that lines up with our king, count our pieces on the squares between. Exactly one means that piece is *pinned*: it may move only along the line through the king and the pinner (the whole line, so it may capture the pinner).
3. **Attacked squares for the king**: the king may step to a square only if the enemy does not attack it. The king itself is removed from the board when testing, otherwise a rook's attack "stops" at the king and the square behind it looks safe (the classic *x-ray* bug).

Two moves do not fit the mask scheme and get an explicit test on the resulting position:

- **En passant** removes two pawns from one rank at once. If our king and an enemy rook are on that rank, the capture can expose the king even though neither pawn alone was pinned. Kingside plays it on the occupancy and checks the king.
- **Castling** (below).

### Chess960 castling

Standard chess has one castling geometry; Chess960 has hundreds. The rule that covers all of them: the king ends on the g (king side) or c (queen side) file, the rook on f or d, regardless of where they started, and

- every square either piece crosses or lands on is empty, *except* the king and that rook themselves;
- the king's start, path and destination squares are not attacked;
- after the king and rook are lifted off the board, the destination is still not attacked. This catches a rook that was shielding the destination from an enemy rook behind it.

Awkward but legal cases the tests pin down: the king is already on its destination (it "castles" by moving only the rook), the rook is already on its destination, and king and rook swap squares. That is why a castling move is encoded as "king takes own rook" (`from` = king square, `to` = rook square): it is the only encoding that is never ambiguous, and it is what `UCI_Chess960` engines use.

### Attack tables vs sliding-piece rays

Knights, kings and pawns are *leapers*: their attack set depends only on where they stand, so we precompute `KNIGHT[sq]`, `KING[sq]`, `PAWN[color][sq]` once, and generating a knight's moves is one table lookup and one AND with "not our pieces".

Sliders (rook, bishop, queen) depend on what blocks them. Options:

| Approach | Idea | Cost |
| --- | --- | --- |
| Walk the ray square by square | loop until you hit something | simplest, a loop per direction |
| Classical rays (chosen) | per direction, an empty-board ray per square; the first blocker is the lowest (or highest) set bit of `ray & occupancy`; cut everything beyond it using the blocker's own ray | 4 table reads and a bit scan per slider direction, no big tables |
| Magic bitboards | `table[sq][(occ & mask) * magic >>> shift]` | one multiply and one lookup, but 800 KB of tables and a 64x64-bit multiply |

**Why magic bitboards are hard with two 32-bit halves.** The index is the *high bits of a 64-bit product*: `(occ & mask) * magic` where both are 64-bit. JavaScript's `Math.imul` is 32x32 to the low 32 bits only, so a 64-bit multiply needs about four `imul`s and carry fixing, and then you have to extract the top bits across two halves. The magic numbers themselves must be found by search (done offline in C engines and shipped as a table), and the attack tables are about 100,000 entries, each a *pair* of words here. The extra instructions eat most of the advantage, and the bundle grows by hundreds of kilobytes for web and mobile. Classical rays are a few more instructions per slider but need only `8 * 64 * 2` words of tables, work with `Math.clz32` for the high-bit scan, and are easy to verify. If profiles say sliders dominate, a `BigInt`-free "kindergarten" or PEXT-style rank lookup is the next thing to try, not magics.

### Make/unmake vs copy-make, and immutable positions

- **Make/unmake**: one mutable board; `make(move)` changes it and records what is needed to undo; `unmake()` restores it. No copying, but every make must be paired with an unmake, and bugs here corrupt the whole search.
- **Copy-make**: write the child position into a *new* board and leave the parent untouched. A bitboard position is 24 words, so copying costs about as much as the bookkeeping for undo, and there is nothing to undo.

Kingside uses copy-make into a **preallocated stack** (`SearchStack`): ply `p` owns a slice of one big `Uint32Array`, so perft allocates nothing while it runs. The public API is immutable on top of that: `makeMove(position, move)` returns a new `Position` and never changes its input, so positions can be cached, shared between React renders and compared without defensive copies. Unmake is not needed anywhere; an immutable history is just a list of positions.

### Perft: the correctness oracle

Perft ("performance test") counts the leaves of the legal-move tree to a fixed depth. The numbers for well-known positions are published and independently verified by many engines. A generator that matches them at depths 4 to 6 is, in practice, correct.

Why such a blunt test catches almost every bug:

- **A single wrong move multiplies.** One missing (or extra) legal move at the root loses (or adds) a whole subtree of thousands of nodes at depth 5. A bug that only triggers in a rare position still shows up, because depth 5 visits millions of positions and most rare corner cases occur somewhere in them.
- **Nothing is mocked.** Generation, make, castling-rights bookkeeping, en passant bookkeeping and promotions all feed the next ply, so a wrong castling right after move 3 changes counts at ply 5.
- **The reference positions were designed as traps.** Kiwipete has every move type at once; position 3 has en passant discovered checks; position 4 has promotions and castling into check; the 960 set exercises every castling geometry.
- **Counts localise bugs.** `perftDivide` prints the count per root move. Compare to another engine's `go perft N` output, find the move whose number differs, play it, and repeat one ply shallower until a single position is left.

What perft does not test: anything outside move *generation* (FEN, SAN, repetition, the fifty-move rule), and it cannot tell you a move is *missing* when both implementations agree on the same mistake (hence several independent reference sources).

## How Kingside uses it

- `attacks.ts`: leaper tables, 8 direction rays, `BETWEEN` and `LINE` tables (the squares between two aligned squares, and the whole line through them), classical slider attacks.
- `movegen.ts`: `generate` (legal moves into a preallocated buffer), `makeInto` (copy-make), and the public `legalMoves`, `makeMove`, `isCheck`, `isCheckmate`, `isStalemate`.
- `perft.ts`: `perft` with bulk counting on the last ply (the leaves are just the number of legal moves, so they are never played), and `perftDivide`.
- `perft-positions.ts`: the reference counts with sources. `perft.test.ts` runs depth 1 to 4 or 5 for 7 standard positions and 1 to 3 or 4 for 16 Chess960 positions in under a second; `pnpm --filter @kingside/chess-core perft:deep` runs everything to depth 5 or 6 (about 15 seconds).
- `rules.ts`: position legality (`isValid`), insufficient material and `gameStatus`.

## Further reading

- Chess Programming Wiki: [Perft](https://www.chessprogramming.org/Perft), [Perft Results](https://www.chessprogramming.org/Perft_Results), [Chess960 Perft Results](https://www.chessprogramming.org/Chess960_Perft_Results)
- Chess Programming Wiki: [Pin](https://www.chessprogramming.org/Pin), [Magic Bitboards](https://www.chessprogramming.org/Magic_Bitboards), [Classical Approach](https://www.chessprogramming.org/Classical_Approach), [Copy-Make](https://www.chessprogramming.org/Copy-Make)
- Stockfish `movegen.cpp` and `position.cpp` (`legal()`, `slider_blockers`) for the production version of the pin and en passant logic
