# 0016 · Parsing and serialising a human notation: SAN, LAN and UCI

## The idea

Every system that talks to humans ends up with a *notation*: a text format people can read and type. Chess has three, and each teaches a different lesson about parsers.

| Notation | Example | Who uses it | Needs the position to parse? |
| --- | --- | --- | --- |
| UCI | `e2e4`, `e7e8q`, `e1g1` | engines, APIs | no (context-free) |
| LAN | `Ng1-f3`, `e4xd5` | some books, UIs | no, but a check is still wise |
| SAN | `Nf3`, `Nbd2`, `exd6`, `O-O`, `Qh4e1+` | PGN, books, humans | **yes** |

### Tokenise, then resolve

A UCI move is a fixed-shape string, so a regex and two table lookups are the whole parser. SAN is different: `Nd2` says "a knight goes to d2" and leaves out *which* knight, because the writer assumed the reader can see the board. A grammar alone cannot tell you the answer; the text is only meaningful relative to a position. That is what "context-sensitive" means here.

So Kingside's `parseSan` is two stages:

1. **Tokenise** with one regex into `piece? fromFile? fromRank? (x|-)? destination promotion?`. This stage knows nothing about chess.
2. **Resolve** by filtering the list of legal moves: same piece type, same destination, matching whatever from-file and from-rank hints were given, matching the promotion. Zero survivors: `illegal`. Exactly one: that is the move. More than one: `ambiguous`, with the candidates in the error.

Using the legal move list as the "dictionary" means the parser can never return an illegal move, and pins and checks are handled for free: a pinned knight is simply not a candidate, which is exactly why SAN does not disambiguate against it.

### Disambiguation rules

When writing SAN, find the *other* legal moves by the same piece type to the same square, then use the shortest hint that separates the move from all of them:

1. nobody else can go there: no hint (`Nf3`)
2. the file differs from every rival: file (`Nbd2`)
3. otherwise the rank differs from every rival: rank (`R1a3`)
4. otherwise both, i.e. the whole from-square (`Qh4e1`, needed with three queens)

The order matters: file first, because it is the more common convention, and it is why `Q1e1` and `Qee1` can both appear in the same position beside `Qh4e1`. Pawns never need a hint; their captures always carry the from-file (`exd5`).

### Be liberal in what you accept, strict in what you emit

Real PGN files come from many exporters, and people type moves by hand. `parseSan` accepts `0-0`, `e8Q`, `e8=Q`, `e8(Q)`, `Pe4`, a redundant `x`, a spelled-out from-square, trailing `!?`, `e.p.`, and wrong or missing `+`/`#`. `moveToSan` emits exactly one spelling per move (`O-O`, `e8=Q`, minimal hints, correct suffix). This is Postel's law with a twist: leniency lives only at the input boundary, and the output is canonical so equal moves compare equal as text and diffs of PGN files stay quiet.

Leniency has a limit: where guessing would silently pick a move (an ambiguous knight, a missing promotion piece) we return an error instead.

### Chess960 and UCI

Castling in UCI is `e1g1` in standard chess but `e1h1` (king takes own rook) in Chess960, where the king's destination can equal its start square or the rook's. Kingside stores castling internally as king-takes-rook, so the 960 form is lossless and the standard form is derived. `parseUci` accepts both unless `chess960: true`. One residual ambiguity is documented: if a king one step from g1 castles short, `f1g1` reads as a plain king move first.

### Round-trip property testing

The strongest test for a pair `format` and `parse` is the property `parse(format(x)) === x` for **every** x in a corpus, rather than hand-picked examples. Here: every legal move of every perft position (standard and Chess960) and of every position one move later, checked through SAN, LAN, UCI and SAN without suffixes, plus "no two moves in a position share a SAN". Perft positions were built to be move-generation stress tests, so they are full of promotions, castling, en passant and crowded disambiguation. A property test finds bugs nobody thought to write an example for; the table tests then pin the intended spelling.

## How Kingside uses it

- `packages/chess-core/src/notation.ts`: `moveToSan`, `moveToLan`, `parseSan`, `parseUci`, typed errors.
- `packages/chess-core/src/notation.test.ts`: table tests plus the round-trip property.
- `moveToUci` lives in `move.ts` (#73); it shares the castling-destination helper with `parseUci`.
- The `+`/`#` suffix is computed by playing the move and asking move generation whether the opponent is in check and has any legal reply.

## Try it

Write a position with three queens that can reach one square and predict the three SAN strings before running `moveToSan`. Then ask: why does SAN disambiguate file before rank, and what would break if two tools chose differently? (Answer: nothing at the parse level, because the parser accepts both; but text comparison and PGN diffing would disagree.)

## Further reading

- PGN specification, section 8.2.3 (SAN): <https://www.saremba.de/chessgml/standards/pgn/pgn-complete.htm>
- UCI protocol and `UCI_Chess960`: <https://www.shredderchess.com/download/div/uci.zip>
- Chess Programming Wiki: [Algebraic Chess Notation](https://www.chessprogramming.org/Algebraic_Chess_Notation)
- Jon Postel, "be conservative in what you send, liberal in what you accept" (RFC 761) and its critics
