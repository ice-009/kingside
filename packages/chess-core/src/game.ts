// A game in progress: a position plus its Zobrist hash and the hashes of the positions that came
// before it. The hash and history are what make repetition detectable; Position stays a plain
// value (see docs/learn/0013-hashing-for-identity.md, "Incremental hashing in practice").

import type { Move } from "./move.ts";
import { legalEpSquare, makeMoveHashed } from "./movegen.ts";
import { type Position, startingPosition } from "./position.ts";
import {
  epHashFile,
  type Hash64,
  hashEpFile,
  hashEquals,
  hashPosition,
  xorHash,
} from "./zobrist.ts";

/**
 * Immutable snapshot of a game. `hash` is `hashPosition(position)`, carried incrementally.
 * `history` holds the *repetition keys* of the earlier positions (oldest first, the position just
 * before `position` last) that could still repeat, that is, only those since the last capture or
 * pawn move: exactly `position.halfmoveClock` of them at most. Nothing before an irreversible
 * move can ever recur, so the list never grows past the fifty-move window.
 */
export interface GameState {
  readonly position: Position;
  readonly hash: Hash64;
  readonly history: readonly Hash64[];
}

/** Starts tracking from any position. Earlier history is unknown, so it starts empty. */
export function gameFromPosition(position: Position, history: readonly Hash64[] = []): GameState {
  return { position, hash: hashPosition(position), history };
}

export function startGame(): GameState {
  return gameFromPosition(startingPosition());
}

/**
 * The key used to decide "same position" for repetition: the Polyglot hash, except that an
 * en-passant file the hash includes is removed again when the capture is not actually legal.
 *
 * Polyglot hashes the file whenever a pawn stands next to the pushed pawn (a pseudo-legal
 * capture); FIDE's rule 9.2 counts the right only when a *legal* capture exists. They differ when
 * the capturing pawn is pinned. Checking legality only in that rare case keeps this nearly free.
 */
export function repetitionKey(position: Position, hash: Hash64): Hash64 {
  const file = epHashFile(position.board, position.turn, position.epSquare);
  if (file === null || legalEpSquare(position) !== null) return hash;
  return xorHash(hash, hashEpFile(file));
}

/**
 * Plays `move` (assumed legal) and returns the next state. O(1) hash update plus a copy of at most
 * `halfmoveClock` history entries. An irreversible move (capture or pawn move, clock back to 0)
 * drops the whole history.
 */
export function playMove(state: GameState, move: Move): GameState {
  const next = makeMoveHashed(state.position, state.hash, move);
  const clock = next.position.halfmoveClock;
  if (clock === 0) return { position: next.position, hash: next.hash, history: [] };
  const history = [...state.history, repetitionKey(state.position, state.hash)];
  return {
    position: next.position,
    hash: next.hash,
    history: history.length > clock ? history.slice(history.length - clock) : history,
  };
}

/**
 * How many times the current position has occurred in `history` plus now (1 = first time).
 *
 * Only earlier positions with the same side to move can match, and the side to move alternates
 * every ply, so only every second entry is compared: distance 2, 4, 6, ... back. Only the last
 * `halfmoveClock` plies can match at all, because a capture or pawn move changes the material or
 * pawn structure for good.
 */
export function repetitionCount(state: GameState): number {
  return countRepetitions(state.position, repetitionKey(state.position, state.hash), state.history);
}

export function countRepetitions(
  position: Position,
  key: Hash64,
  history: readonly Hash64[],
): number {
  let count = 1;
  const oldest = Math.max(0, history.length - position.halfmoveClock);
  for (let i = history.length - 2; i >= oldest; i -= 2) {
    if (hashEquals(history[i] as Hash64, key)) count++;
  }
  return count;
}
