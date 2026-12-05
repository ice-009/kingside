#!/usr/bin/env python3
"""Checks that an independent PGN implementation (python-chess) reads Kingside's PGN output.

Usage:
    python3 packages/chess-core/scripts/validate-pgn-python-chess.py FILE.pgn [FILE.pgn ...]

With no arguments it reads every file in packages/chess-core/test-vectors/pgn/golden/.
Exits 1 if python-chess reports any error (an illegal or unreadable move, a bad FEN, ...).
For each game it prints what python-chess understood, so the counts can be compared by eye with
Kingside's own reading: moves on the mainline, nodes in the whole tree (variations included),
comments and NAGs, and the final position.

Requires python-chess (GPL-3.0, used only as a test oracle, never shipped): pip install chess
"""

import io
import sys
from pathlib import Path

import chess
import chess.pgn

GOLDEN = Path(__file__).resolve().parent.parent / "test-vectors" / "pgn" / "golden"


def count_tree(game: chess.pgn.Game) -> tuple[int, int, int]:
    """(nodes, comments, nags) over the whole tree, variations included; the root is not a node."""
    nodes = comments = nags = 0
    stack = list(game.variations)
    if game.comment:
        comments += 1
    while stack:
        node = stack.pop()
        nodes += 1
        comments += bool(node.comment) + bool(node.starting_comment)
        nags += len(node.nags)
        stack.extend(node.variations)
    return nodes, comments, nags


def validate(path: Path) -> int:
    """Reads every game in `path`; returns the number of errors python-chess reported."""
    errors = 0
    text = path.read_text(encoding="utf-8")
    stream = io.StringIO(text)
    index = 0
    while (game := chess.pgn.read_game(stream)) is not None:
        nodes, comments, nags = count_tree(game)
        board = game.end().board()
        mainline = sum(1 for _ in game.mainline_moves())
        print(
            f"{path.name} #{index}: {game.headers.get('Event', '?')!r} "
            f"mainline={mainline} nodes={nodes} comments={comments} nags={nags} "
            f"clocks={sum(1 for n in game.mainline() if n.clock() is not None)} "
            f"result={game.headers.get('Result')} end={board.fen()}"
        )
        for error in game.errors:
            print(f"  ERROR: {error}")
            errors += 1
        index += 1
    if index == 0:
        print(f"{path.name}: no games found")
        errors += 1
    return errors


def main() -> int:
    files = [Path(a) for a in sys.argv[1:]] or sorted(GOLDEN.glob("*.pgn"))
    print(f"python-chess {chess.__version__}")
    errors = sum(validate(f) for f in files)
    print(f"{len(files)} file(s), {errors} error(s)")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
