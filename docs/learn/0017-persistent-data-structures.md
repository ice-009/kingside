# 0017 · Persistent (immutable) data structures: structural sharing, stable ids and op logs

## The idea

A **persistent** data structure never changes in place. An "edit" returns a new value and the old
value stays valid and unchanged. That sounds expensive (copy the whole game on every keystroke?)
but it is not, because of **structural sharing**: the new value reuses every part of the old one
that did not change, by reference.

Kingside's game tree (`packages/chess-core/src/tree`) is the worked example. A game is a tree of
`Node`s (a move, the position after it, comments, NAGs, shapes, clock, eval, children). Adding a
comment to move 30 of a 60-move game with five variations does not copy 300 nodes.

## Path copying

Only the nodes on the path from the root to the edited node can differ, because each of them
points (directly or indirectly) at the changed node. So an edit copies exactly that spine and
points the copies at the old, untouched siblings:

```text
before:            root                 after setComment(..., n3):      root'
                  /    \                                              /    \
                n1      v1  (variation)                            n1'      v1   <- same object
                 |                                                  |
                n2                                                 n2'
                 |                                                  |
                n3                                                 n3'
                 |                                                  |
                n4                                                 n4   <- same object
```

The cost of an edit is O(depth), not O(size). Nothing is mutated, so a reader holding the old
root never sees a half-applied edit. If an edit would change nothing (adding a NAG that is
already there, promoting the first variation), the function returns the **same game object**, so
`after === before` tells you "nothing happened".

The tests assert all of this with `===`: edited spine nodes are different objects, everything
else is `toBe` the same object.

## Why immutability makes three things simple

- **Undo/redo.** Keep the old values. Undo is `current = stack.pop()`. There is no inverse
  operation to write and no way for an undo to restore "almost" the old state. Each snapshot
  costs only the spine that changed, so a 1,000-step history is cheap.
- **React rendering.** React skips work when props are `===`. With shared subtrees a variation
  that was not touched is the same object, so a memoised `<Variation node={n} />` does not
  re-render. With a mutable tree you would need dirty flags or deep comparison.
- **Sync (#158).** A snapshot you hold cannot change under you while a network round trip is in
  flight, and you can diff two versions by walking both trees and skipping every pair that is
  `===`.

## Stable ids vs paths

Two ways to address a node:

- **Index path** (`[0, 1, 0]`: first child, then second child, then first). Compact, but it
  breaks when siblings are reordered or deleted: "promote this variation" changes what
  `[0, 1]` means.
- **Id path** (`"1.2.5"`): the ids of the nodes from the root down. Kingside gives every node an
  id from a counter stored on the game. Ids are never reused, even after a delete, so an id in a
  stored annotation or an op log can never end up pointing at a different node later.
  Promote and make-mainline reorder siblings but every path stays valid.

The counter is deterministic (the n-th node added gets id n, in base 36), so replaying the same
ops gives the same ids. When a peer or server has to agree on ids, the `addMove` op carries an
explicit `id`.

## Edits as operations (an op log)

Each edit function has a matching `Op` value: plain JSON such as
`{ "type": "setComment", "path": "1.2", "slot": "after", "text": "!" }`.
`applyOp(game, op)` dispatches to the same function you would call directly, so a test proves
"replaying the log equals calling the functions".

Why bother with data when you could call functions?

- **Persist** the log (plus an occasional snapshot) instead of overwriting the whole game (#207).
- **Send** an edit over the wire, validate it on the server with the same code, and apply it on
  every client (#158). All ops are deterministic and pure, so replicas that apply the same ops in
  the same order end with equal trees.
- **Audit and replay**: "what did the user do?" is the list.

The honest limits: ops here are applied in one agreed order. Two people concurrently promoting
and deleting the same node need conflict rules (operational transformation or CRDT ideas);
that is the sync issue's job. Id paths and "no-op returns the same object" are the properties
that make those rules tractable.

## Where Kingside uses it

| Place | What |
| --- | --- |
| `tree/edit.ts` | path-copying edits (`replaceAt`), no-op detection |
| `tree/op.ts` | `Op` union, `applyOp`, `applyOps` |
| `tree/json.ts` | versioned `GameJSON`; positions are rebuilt and legality re-checked on load |
| `tree/property.test.ts` | seeded random edit sequences: still valid, old snapshots unchanged, replay equals direct, undo = keep the old value |

## Trade-offs

- Allocation: each edit allocates O(depth) nodes. Fine for chess games (depth is a few hundred),
  wrong for a hot loop of millions of updates.
- Positions are stored in every node (memory for speed). Parsing a million games would store
  lazily instead; the importer can drop `position` if profiling says so.
- Recursion depth equals game length. A 5,000-ply game is fine; a 100,000-ply "game" is not.

## Further reading

- Chris Okasaki, *Purely Functional Data Structures* (the book behind this idea).
- Rich Hickey, "The Value of Values" and Clojure's persistent vectors (HAMT).
- Immer docs, "Immutable data structures and structural sharing" (same idea, with a proxy API).
- Martin Kleppmann, *Designing Data-Intensive Applications*, ch. 5 and 11 (logs as the source of truth).
