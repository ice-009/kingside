# 0025 · Canonical representations and bounded scores: normalise once, compare in the right units

## The idea

Two separate ideas, both about making numbers mean one thing everywhere.

### 1. One canonical form, converted at the boundary

The same fact often arrives in several shapes. Timestamps come in local time and UTC; money in cents and in dollars; a chess evaluation from the side to move's point of view (the UCI convention) or from White's (the PGN `[%eval]` convention). If every consumer accepts every shape, every consumer must convert, and sooner or later one of them forgets. The bug is quiet: a graph that zig-zags because every other point has the wrong sign.

The fix is a **canonical representation**: pick one form for the inside of the system and convert exactly once, at the boundary where data comes in. This is why databases store UTC and convert to local time only for display. Kingside's canonical evaluation is "from White's point of view". The engine adapter converts on the way in, so the game tree, the eval graph, accuracy and PGN export never need to know whose turn it was.

A canonical form must be able to hold every case, or the conversion has to make a decision. UCI's `mate 0` ("the side to move is already checkmated") has no White-view equivalent in `{ mate: number }`: you would need a negative zero, and `-0` does not survive JSON. So the conversion maps it to a mate in 1 for the winner, and the documentation says so. An edge case that is decided and tested is fine. One that is decided by accident is not.

### 2. Compare in units where equal steps mean equal things

A centipawn score is unbounded, and its meaning is not linear. Dropping from +1.00 to 0.00 throws away a win; dropping from +9.00 to +8.00 changes nothing. A grader that subtracts centipawns would call both "a one-pawn mistake".

A **logistic curve** fixes this by mapping centipawns onto a bounded 0..100 "win percentage":

```text
winPercent(cp) = 50 + 50 * (2 / (1 + exp(-0.00368208 * cp)) - 1)

   cp:   0    +100   +200   +400   +700   +1000
   %:   50    59.1   67.6   81.3   92.9   97.5
```

Near 0 the curve is steep, so a small change matters a lot. Far from 0 it is flat (diminishing returns), so throwing away part of a huge lead barely counts. The constant was not chosen by taste: Lichess fitted it to the outcomes of real games ([lila PR #11148](https://github.com/lichess-org/lila/pull/11148)). This is the same reason probabilities are often handled as log-odds, and why Elo uses a logistic curve to turn a rating gap into an expected score.

Bounded units also make mates easy. A mate is not "infinitely many centipawns", which would break the arithmetic. Lichess clamps cp to ±1000 and, for grading, counts any mate as +1000 as well. For the eval bar, where you want to see a mate getting closer, it gives mates slightly higher values that depend on the distance.

## How Kingside uses it

- `packages/engine/src/eval/normalise.ts`: `normaliseScore(score, turn)` is the boundary conversion from a UCI `Score` to the canonical `Eval` (chess-core's type, the same one the game tree stores). `flipEval`, `evalForSide`, `compareEvals` (a two-part sort key: tier, then value) and `displayEval` (`+0.32`, `#-4`) work on it.
- `packages/engine/src/eval/win-percent.ts`: `winPercent` (flat mates, for grading accuracy and move labels) and `gradedWinPercent` (graded mates, for the eval bar and graph), both copied from Lichess with the source cited.
- `property.test.ts` uses fast-check to check the curve's promises on thousands of random inputs: symmetric, monotone, always finite, and consistent with `compareEvals`.

## Try it

Sort a mixed list of evals with `compareEvals`, then map it through `winPercent` and through `gradedWinPercent`. Where do the two disagree, and which one should the "Blunder" label use? Then think about an accuracy score built on raw centipawns instead: which kind of player would it punish unfairly?

## Further reading

- [Lichess accuracy](https://lichess.org/page/accuracy): how win percentage feeds into accuracy.
- [Logistic function](https://en.wikipedia.org/wiki/Logistic_function), and Elo's [expected score](https://en.wikipedia.org/wiki/Elo_rating_system#Mathematical_details), the same curve used for ratings.
- Martin Fowler, [Value Object](https://martinfowler.com/bliki/ValueObject.html): one type that means one thing.
