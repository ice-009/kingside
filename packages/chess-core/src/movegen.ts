// Legal move generation and copy-make. The design (see docs/learn/0012):
//
// * Legal, not pseudo-legal. We compute the king's checkers and the set of pinned pieces once
//   per position, then emit only moves that keep the king safe: while in check a move must
//   capture the checker or block the ray; a pinned piece may only move along its pin line; the
//   king may only step to unattacked squares. No move is generated and then thrown away,
//   except en passant and castling, which have corner cases that get an explicit full test.
// * Copy-make. A child position is written into the next slot of a preallocated stack, so there
//   is no unmake and no allocation in the search loop. Positions stay immutable to callers.
// * Everything is a (lo, hi) uint32 pair held in locals; no BigInt anywhere.

import {
  BETWEEN,
  BISHOP_RAYS,
  bishopAttacks,
  KING,
  KNIGHT,
  LINE,
  OUT,
  PAWN,
  queenAttacks,
  ROOK_RAYS,
  rookAttacks,
} from "./attacks.ts";
import { bit, lsb32, popcount32 } from "./bitboard.ts";
import { BOARD_WORDS } from "./board.ts";
import {
  type Move,
  MoveFlag,
  packedFlag,
  packedFrom,
  packedPiece,
  packedPromotion,
  packedTo,
  packMove,
  unpackMove,
} from "./move.ts";
import type { Position } from "./position.ts";
import { Color, PieceType, type SideCastling } from "./types.ts";
import { epHashFileAt, type Hash64, TURN_KEY_INDEX, ZERO_HASH, ZOBRIST_KEYS } from "./zobrist.ts";

const MAX_MOVES = 256; // the maximum number of legal moves in any position is 218
const { Pawn, Knight, Bishop, Rook, Queen, King } = PieceType;

// First index of the castling keys (order: white short, white long, black short, black long, the
// same order as the four castling slots here) and of the en-passant file keys in the Polyglot table.
const CASTLING_KEYS = 768;
const EP_KEYS = 772;

const g = (table: Uint32Array, i: number): number => table[i] as number;

/**
 * Preallocated search stack: ply `p` owns board words `[p*24, p*24+24)`, four castling rook files
 * (white king side, white queen side, black king side, black queen side; -1 = right gone), a turn,
 * an en-passant square (-1 = none), the Zobrist hash as two halves, and room for `MAX_MOVES`
 * packed moves.
 *
 * Hash tracking is opt-in (`trackHash`, default off): when on, `makeInto` also writes the child's
 * hash, derived from the parent's with O(1) XORs; the root's hash must be set with `setHash`.
 * Perft never reads hashes, so it leaves tracking off and pays nothing (see 0013).
 */
export class SearchStack {
  readonly boards: Uint32Array;
  readonly castling: Int8Array;
  readonly turn: Uint8Array;
  readonly ep: Int8Array;
  readonly moves: Int32Array;
  readonly hashHi: Uint32Array;
  readonly hashLo: Uint32Array;
  /** When true, `makeInto` maintains `hashHi`/`hashLo` for the child slot. */
  trackHash = false;

  readonly plies: number;

  constructor(plies: number) {
    this.plies = plies;
    this.boards = new Uint32Array(plies * BOARD_WORDS);
    this.castling = new Int8Array(plies * 4);
    this.turn = new Uint8Array(plies);
    this.ep = new Int8Array(plies);
    this.moves = new Int32Array(plies * MAX_MOVES);
    this.hashHi = new Uint32Array(plies);
    this.hashLo = new Uint32Array(plies);
  }

  /** Sets the hash of slot `ply` and turns hash tracking on. Call after `load`. */
  setHash(ply: number, hash: Hash64): void {
    this.hashHi[ply] = hash.hi;
    this.hashLo[ply] = hash.lo;
    this.trackHash = true;
  }

  /** The Zobrist hash of slot `ply` as a fresh `Hash64`. */
  hashAt(ply: number): Hash64 {
    return { hi: this.hashHi[ply] as number, lo: this.hashLo[ply] as number };
  }

  /** Copies `position` into slot `ply`. Throws if a side has no king. */
  load(ply: number, position: Position): void {
    this.boards.set(position.board, ply * BOARD_WORDS);
    this.turn[ply] = position.turn;
    this.ep[ply] = position.epSquare ?? -1;
    const sides: [SideCastling, SideCastling] = [position.castling.white, position.castling.black];
    for (const color of [Color.White, Color.Black]) {
      const side = sides[color] as SideCastling;
      this.castling[ply * 4 + color * 2] = side.kingSide ?? -1;
      this.castling[ply * 4 + color * 2 + 1] = side.queenSide ?? -1;
      const k = ply * BOARD_WORDS + color * 12 + King * 2;
      if (this.boards[k] === 0 && this.boards[k + 1] === 0) {
        throw new RangeError("position has no king for one of the sides");
      }
    }
  }
}

const ATT = new Uint32Array(2); // result of attackersTo
let pinLo = 0;
let pinHi = 0;

/**
 * Writes the (lo, hi) set of `by`'s pieces attacking `sq` into `ATT`, for occupancy (occLo, occHi).
 * Pawns in (remLo, remHi) are ignored: used for en passant, where the captured pawn disappears.
 */
function attackersTo(
  b: Uint32Array,
  o: number,
  sq: number,
  by: number,
  occLo: number,
  occHi: number,
  remLo: number,
  remHi: number,
): void {
  const c = o + by * 12;
  const i = sq * 2;
  let lo = g(PAWN, (by ^ 1) * 128 + i) & g(b, c) & ~remLo;
  let hi = g(PAWN, (by ^ 1) * 128 + i + 1) & g(b, c + 1) & ~remHi;
  lo |= (g(KNIGHT, i) & g(b, c + Knight * 2)) | (g(KING, i) & g(b, c + King * 2));
  hi |= (g(KNIGHT, i + 1) & g(b, c + Knight * 2 + 1)) | (g(KING, i + 1) & g(b, c + King * 2 + 1));
  const bqLo = g(b, c + Bishop * 2) | g(b, c + Queen * 2);
  const bqHi = g(b, c + Bishop * 2 + 1) | g(b, c + Queen * 2 + 1);
  if ((g(BISHOP_RAYS, i) & bqLo) !== 0 || (g(BISHOP_RAYS, i + 1) & bqHi) !== 0) {
    bishopAttacks(sq, occLo, occHi);
    lo |= (OUT[0] as number) & bqLo;
    hi |= (OUT[1] as number) & bqHi;
  }
  const rqLo = g(b, c + Rook * 2) | g(b, c + Queen * 2);
  const rqHi = g(b, c + Rook * 2 + 1) | g(b, c + Queen * 2 + 1);
  if ((g(ROOK_RAYS, i) & rqLo) !== 0 || (g(ROOK_RAYS, i + 1) & rqHi) !== 0) {
    rookAttacks(sq, occLo, occHi);
    lo |= (OUT[0] as number) & rqLo;
    hi |= (OUT[1] as number) & rqHi;
  }
  ATT[0] = lo;
  ATT[1] = hi;
}

function isAttacked(
  b: Uint32Array,
  o: number,
  sq: number,
  by: number,
  occLo: number,
  occHi: number,
): boolean {
  attackersTo(b, o, sq, by, occLo, occHi, 0, 0);
  return ((ATT[0] as number) | (ATT[1] as number)) !== 0;
}

/** Mask of `sq` within the low / high word (0 when the square lives in the other word). */
const loBit = (sq: number): number => (sq < 32 ? bit(sq) : 0);
const hiBit = (sq: number): number => (sq < 32 ? 0 : bit(sq));

const has = (lo: number, hi: number, sq: number): boolean =>
  sq < 32 ? ((lo >>> sq) & 1) !== 0 : ((hi >>> (sq - 32)) & 1) !== 0;

function squareOfKing(b: Uint32Array, o: number, color: number): number {
  const lo = g(b, o + color * 12 + King * 2);
  return lo !== 0 ? lsb32(lo) : 32 + lsb32(g(b, o + color * 12 + King * 2 + 1));
}

/** Number of enemy pieces attacking `color`'s king in slot `ply`. */
export function attackersOfKing(s: SearchStack, ply: number, color: number): number {
  const b = s.boards;
  const o = ply * BOARD_WORDS;
  let oLo = 0;
  let oHi = 0;
  for (let i = 0; i < 12; i++) {
    oLo |= g(b, o + i * 2);
    oHi |= g(b, o + i * 2 + 1);
  }
  attackersTo(b, o, squareOfKing(b, o, color), color ^ 1, oLo, oHi, 0, 0);
  return popcount32(ATT[0] as number) + popcount32(ATT[1] as number);
}

function addPin(
  ksq: number,
  sniper: number,
  occLo: number,
  occHi: number,
  ownLo: number,
  ownHi: number,
) {
  const k = (ksq * 64 + sniper) * 2;
  const lo = g(BETWEEN, k) & occLo;
  const hi = g(BETWEEN, k + 1) & occHi;
  // Exactly one piece between the sniper and our king, and it is ours: it is pinned.
  if ((lo === 0 && hi === 0) || (lo !== 0 && hi !== 0)) return;
  if (lo !== 0 ? (lo & (lo - 1)) !== 0 : (hi & (hi - 1)) !== 0) return;
  if ((lo & ownLo) !== 0 || (hi & ownHi) !== 0) {
    pinLo |= lo;
    pinHi |= hi;
  }
}

function emitBits(m: Int32Array, n: number, from: number, piece: number, lo: number, hi: number) {
  let w = lo;
  while (w !== 0) {
    m[n++] = packMove(from, lsb32(w), 0, MoveFlag.Normal, piece);
    w &= w - 1;
  }
  w = hi;
  while (w !== 0) {
    m[n++] = packMove(from, 32 + lsb32(w), 0, MoveFlag.Normal, piece);
    w &= w - 1;
  }
  return n;
}

function emitPawnMove(m: Int32Array, n: number, from: number, to: number, flag: number): number {
  const r = to >> 3;
  if (r === 0 || r === 7) {
    for (let promo = Knight; promo <= Queen; promo++) {
      m[n++] = packMove(from, to, promo, MoveFlag.Normal, Pawn);
    }
    return n;
  }
  m[n++] = packMove(from, to, 0, flag, Pawn);
  return n;
}

/**
 * Writes the legal moves of the side to move at slot `ply` into `s.moves` (starting at
 * `ply * 256`) and returns how many. Order is deterministic: king, pawns, knights, bishops,
 * rooks, queens, then castling; ascending from-square within a piece type.
 */
export function generate(s: SearchStack, ply: number): number {
  const b = s.boards;
  const m = s.moves;
  const o = ply * BOARD_WORDS;
  const us = s.turn[ply] as number;
  const them = us ^ 1;
  const uo = o + us * 12;
  const to = o + them * 12;
  let uLo = 0;
  let uHi = 0;
  let tLo = 0;
  let tHi = 0;
  for (let t = 0; t < 12; t += 2) {
    uLo |= g(b, uo + t);
    uHi |= g(b, uo + t + 1);
    tLo |= g(b, to + t);
    tHi |= g(b, to + t + 1);
  }
  const occLo = uLo | tLo;
  const occHi = uHi | tHi;
  const ksq = squareOfKing(b, o, us);
  const k2 = ksq * 2;
  let n = ply * MAX_MOVES;
  const start = n;

  // Checkers: enemy pieces attacking our king.
  attackersTo(b, o, ksq, them, occLo, occHi, 0, 0);
  const chLo = ATT[0] as number;
  const chHi = ATT[1] as number;
  const checkers = popcount32(chLo) + popcount32(chHi);

  // King steps (the king itself is removed from the occupancy so it cannot hide behind itself).
  const kbLo = loBit(ksq);
  const kbHi = hiBit(ksq);
  let w = g(KING, k2) & ~uLo;
  for (let pass = 0; pass < 2; pass++) {
    while (w !== 0) {
      const sq = lsb32(w) + pass * 32;
      w &= w - 1;
      if (!isAttacked(b, o, sq, them, occLo & ~kbLo, occHi & ~kbHi)) {
        m[n++] = packMove(ksq, sq, 0, MoveFlag.Normal, King);
      }
    }
    w = g(KING, k2 + 1) & ~uHi;
  }

  if (checkers < 2) {
    // Squares a non-king move may land on: anywhere, or (single check) the checker / the ray.
    let cmLo = -1;
    let cmHi = -1;
    if (checkers === 1) {
      const c = chLo !== 0 ? lsb32(chLo) : 32 + lsb32(chHi);
      const bi = (ksq * 64 + c) * 2;
      cmLo = g(BETWEEN, bi) | loBit(c);
      cmHi = g(BETWEEN, bi + 1) | hiBit(c);
    }

    // Pinned pieces: our pieces alone between a slider and our king.
    pinLo = 0;
    pinHi = 0;
    const rqLo = g(b, to + Rook * 2) | g(b, to + Queen * 2);
    const rqHi = g(b, to + Rook * 2 + 1) | g(b, to + Queen * 2 + 1);
    const bqLo = g(b, to + Bishop * 2) | g(b, to + Queen * 2);
    const bqHi = g(b, to + Bishop * 2 + 1) | g(b, to + Queen * 2 + 1);
    for (let kind = 0; kind < 2; kind++) {
      const rays = kind === 0 ? ROOK_RAYS : BISHOP_RAYS;
      let sLo = g(rays, k2) & (kind === 0 ? rqLo : bqLo);
      let sHi = g(rays, k2 + 1) & (kind === 0 ? rqHi : bqHi);
      while (sLo !== 0) {
        addPin(ksq, lsb32(sLo), occLo, occHi, uLo, uHi);
        sLo &= sLo - 1;
      }
      while (sHi !== 0) {
        addPin(ksq, 32 + lsb32(sHi), occLo, occHi, uLo, uHi);
        sHi &= sHi - 1;
      }
    }

    // Pawns.
    const dir = us === Color.White ? 8 : -8;
    const homeRank = us === Color.White ? 1 : 6;
    const ep = s.ep[ply] as number;
    for (let half = 0; half < 2; half++) {
      let pw = g(b, uo + Pawn * 2 + half);
      while (pw !== 0) {
        const from = lsb32(pw) + half * 32;
        pw &= pw - 1;
        const pinned = has(pinLo, pinHi, from);
        const li = (ksq * 64 + from) * 2;
        const plLo = pinned ? g(LINE, li) : -1;
        const plHi = pinned ? g(LINE, li + 1) : -1;
        const okLo = cmLo & plLo;
        const okHi = cmHi & plHi;
        const one = from + dir;
        if (!has(occLo, occHi, one)) {
          if (has(okLo, okHi, one)) n = emitPawnMove(m, n, from, one, MoveFlag.Normal);
          const two = one + dir;
          if (from >> 3 === homeRank && !has(occLo, occHi, two) && has(okLo, okHi, two)) {
            m[n++] = packMove(from, two, 0, MoveFlag.DoublePush, Pawn);
          }
        }
        const pi = us * 128 + from * 2;
        let cLo = g(PAWN, pi) & tLo & okLo;
        let cHi = g(PAWN, pi + 1) & tHi & okHi;
        while (cLo !== 0) {
          n = emitPawnMove(m, n, from, lsb32(cLo), MoveFlag.Normal);
          cLo &= cLo - 1;
        }
        while (cHi !== 0) {
          n = emitPawnMove(m, n, from, 32 + lsb32(cHi), MoveFlag.Normal);
          cHi &= cHi - 1;
        }
        if (ep >= 0 && has(g(PAWN, pi), g(PAWN, pi + 1), ep)) {
          // En passant removes two pieces from one rank at once, so test the result directly.
          const cap = ep - dir;
          const nLo = (occLo & ~loBit(cap) & ~loBit(from)) | loBit(ep);
          const nHi = (occHi & ~hiBit(cap) & ~hiBit(from)) | hiBit(ep);
          attackersTo(b, o, ksq, them, nLo, nHi, loBit(cap), hiBit(cap));
          if (((ATT[0] as number) | (ATT[1] as number)) === 0) {
            m[n++] = packMove(from, ep, 0, MoveFlag.EnPassant, Pawn);
          }
        }
      }
    }

    // Knights (a pinned knight can never move), then sliders along their pin line.
    for (let type = Knight; type <= Queen; type++) {
      for (let half = 0; half < 2; half++) {
        let pw = g(b, uo + type * 2 + half);
        while (pw !== 0) {
          const from = lsb32(pw) + half * 32;
          pw &= pw - 1;
          const pinned = has(pinLo, pinHi, from);
          let dLo: number;
          let dHi: number;
          if (type === Knight) {
            if (pinned) continue;
            dLo = g(KNIGHT, from * 2);
            dHi = g(KNIGHT, from * 2 + 1);
          } else {
            if (type === Bishop) bishopAttacks(from, occLo, occHi);
            else if (type === Rook) rookAttacks(from, occLo, occHi);
            else queenAttacks(from, occLo, occHi);
            dLo = OUT[0] as number;
            dHi = OUT[1] as number;
            if (pinned) {
              const li = (ksq * 64 + from) * 2;
              dLo &= g(LINE, li);
              dHi &= g(LINE, li + 1);
            }
          }
          n = emitBits(m, n, from, type, dLo & ~uLo & cmLo, dHi & ~uHi & cmHi);
        }
      }
    }
    if (checkers === 0) n = castlingMoves(s, ply, n, ksq, occLo, occHi);
  }
  return n - start;
}

function castlingMoves(
  s: SearchStack,
  ply: number,
  n0: number,
  ksq: number,
  occLo: number,
  occHi: number,
): number {
  const b = s.boards;
  const o = ply * BOARD_WORDS;
  const us = s.turn[ply] as number;
  const them = us ^ 1;
  const base = us * 56;
  let n = n0;
  for (let side = 0; side < 2; side++) {
    const rf = s.castling[ply * 4 + us * 2 + side] as number;
    if (rf < 0) continue;
    const rsq = base + rf;
    const kingSide = side === 0;
    const kdest = base + (kingSide ? 6 : 2);
    const rdest = base + (kingSide ? 5 : 3);
    // Every square either piece crosses or lands on must be empty, apart from the two themselves.
    const lo = Math.min(ksq, rsq, kdest, rdest);
    const hi = Math.max(ksq, rsq, kdest, rdest);
    let clear = true;
    for (let sq = lo; sq <= hi && clear; sq++) {
      if (sq !== ksq && sq !== rsq && has(occLo, occHi, sq)) clear = false;
    }
    if (!clear) continue;
    // The king may not pass through or land on an attacked square (its start is not attacked:
    // we are not in check). Then re-check the destination with king and rook lifted: a rook
    // that was shielding the destination along the back rank stops doing so once it moves.
    const step = kdest > ksq ? 1 : -1;
    let safe = true;
    if (kdest !== ksq) {
      for (let sq = ksq + step; ; sq += step) {
        if (isAttacked(b, o, sq, them, occLo, occHi)) {
          safe = false;
          break;
        }
        if (sq === kdest) break;
      }
    }
    if (!safe) continue;
    const liftLo = loBit(ksq) | loBit(rsq);
    const liftHi = hiBit(ksq) | hiBit(rsq);
    if (isAttacked(b, o, kdest, them, occLo & ~liftLo, occHi & ~liftHi)) continue;
    s.moves[n++] = packMove(ksq, rsq, 0, MoveFlag.Castle, King);
  }
  return n;
}

/**
 * Writes the position after packed move `m` (played from slot `ply`) into slot `ply + 1`.
 * The halfmove clock is not tracked here; `makeMove` in this file derives it. With
 * `s.trackHash` the child's Zobrist hash is derived incrementally too (`hashInto`).
 */
export function makeInto(s: SearchStack, ply: number, m: number): void {
  const b = s.boards;
  const src = ply * BOARD_WORDS;
  const dst = src + BOARD_WORDS;
  for (let i = 0; i < BOARD_WORDS; i++) b[dst + i] = b[src + i] as number;
  const us = s.turn[ply] as number;
  const them = us ^ 1;
  const from = packedFrom(m);
  const to = packedTo(m);
  const flag = packedFlag(m);
  const piece = packedPiece(m);
  const toggle = (color: number, type: number, sq: number) => {
    const i = dst + color * 12 + type * 2 + (sq >> 5);
    b[i] = (b[i] as number) ^ (1 << (sq & 31));
  };
  if (flag === MoveFlag.Castle) {
    const base = from & ~7;
    const kingSide = (to & 7) > (from & 7);
    toggle(us, King, from);
    toggle(us, Rook, to);
    toggle(us, King, base + (kingSide ? 6 : 2));
    toggle(us, Rook, base + (kingSide ? 5 : 3));
  } else {
    if (flag === MoveFlag.EnPassant) {
      toggle(them, Pawn, to + (us === Color.White ? -8 : 8));
    } else {
      const half = to >> 5;
      const mask = 1 << (to & 31);
      for (let t = 0; t < 6; t++) {
        const i = dst + them * 12 + t * 2 + half;
        if (((b[i] as number) & mask) !== 0) {
          b[i] = (b[i] as number) ^ mask;
          break;
        }
      }
    }
    toggle(us, piece, from);
    const promo = packedPromotion(m);
    toggle(us, promo === 0 ? piece : promo, to);
  }
  s.turn[ply + 1] = them;
  s.ep[ply + 1] = flag === MoveFlag.DoublePush ? (from + to) >> 1 : -1;
  // Castling rights vanish when the king moves, or when anything moves from or onto a rook's
  // home square (a rook leaving, or a rook being captured there).
  const c = ply * 4;
  for (let i = 0; i < 4; i++) {
    let rook = s.castling[c + i] as number;
    if (rook >= 0) {
      const sq = (i < 2 ? 0 : 56) + rook;
      if (sq === from || sq === to || (piece === King && i >> 1 === us)) rook = -1;
    }
    s.castling[c + 4 + i] = rook;
  }
  if (s.trackHash) hashInto(s, ply, m);
}

/**
 * Derives the hash of slot `ply + 1` from slot `ply`'s by XORing the key of every fact that
 * changed (the same facts `hashPosition` sums). Runs after `makeInto` has written the child.
 */
// Index (doubled: hi at k, lo at k + 1) of a piece key. Polyglot kind = 2 * type + (white ? 1 : 0)
// and the key sits at 64 * kind + square.
const pieceKey = (color: number, type: number, sq: number): number =>
  2 * (64 * (2 * type + 1 - color) + sq);

function hashInto(s: SearchStack, ply: number, m: number): void {
  const K = ZOBRIST_KEYS;
  const b = s.boards;
  const src = ply * BOARD_WORDS;
  const us = s.turn[ply] as number;
  const them = us ^ 1;
  const from = packedFrom(m);
  const to = packedTo(m);
  const flag = packedFlag(m);
  const piece = packedPiece(m);
  let hi = (s.hashHi[ply] as number) ^ (K[2 * TURN_KEY_INDEX] as number);
  let lo = (s.hashLo[ply] as number) ^ (K[2 * TURN_KEY_INDEX + 1] as number);
  let k = 0;
  const oldEp = s.ep[ply] as number;
  if (oldEp >= 0) {
    const file = epHashFileAt(b, src, us, oldEp);
    if (file !== null) {
      hi ^= K[2 * (EP_KEYS + file)] as number;
      lo ^= K[2 * (EP_KEYS + file) + 1] as number;
    }
  }
  if (flag === MoveFlag.Castle) {
    const base = from & ~7;
    const kingSide = (to & 7) > (from & 7);
    k = pieceKey(us, King, from);
    hi ^= K[k] as number;
    lo ^= K[k + 1] as number;
    k = pieceKey(us, Rook, to);
    hi ^= K[k] as number;
    lo ^= K[k + 1] as number;
    k = pieceKey(us, King, base + (kingSide ? 6 : 2));
    hi ^= K[k] as number;
    lo ^= K[k + 1] as number;
    k = pieceKey(us, Rook, base + (kingSide ? 5 : 3));
    hi ^= K[k] as number;
    lo ^= K[k + 1] as number;
  } else {
    if (flag === MoveFlag.EnPassant) {
      k = pieceKey(them, Pawn, to + (us === Color.White ? -8 : 8));
      hi ^= K[k] as number;
      lo ^= K[k + 1] as number;
    } else {
      const half = to >> 5;
      const mask = 1 << (to & 31);
      for (let t = 0; t < 6; t++) {
        if (((b[src + them * 12 + t * 2 + half] as number) & mask) !== 0) {
          k = pieceKey(them, t, to);
          hi ^= K[k] as number;
          lo ^= K[k + 1] as number;
          break;
        }
      }
    }
    k = pieceKey(us, piece, from);
    hi ^= K[k] as number;
    lo ^= K[k + 1] as number;
    const promo = packedPromotion(m);
    k = pieceKey(us, promo === 0 ? piece : promo, to);
    hi ^= K[k] as number;
    lo ^= K[k + 1] as number;
  }
  const c = ply * 4;
  for (let i = 0; i < 4; i++) {
    if ((s.castling[c + i] as number) >= 0 && (s.castling[c + 4 + i] as number) < 0) {
      hi ^= K[2 * (CASTLING_KEYS + i)] as number; // a lost right toggles its key off
      lo ^= K[2 * (CASTLING_KEYS + i) + 1] as number;
    }
  }
  const newEp = s.ep[ply + 1] as number;
  if (newEp >= 0) {
    const file = epHashFileAt(b, src + BOARD_WORDS, them, newEp);
    if (file !== null) {
      hi ^= K[2 * (EP_KEYS + file)] as number;
      lo ^= K[2 * (EP_KEYS + file) + 1] as number;
    }
  }
  s.hashHi[ply + 1] = hi;
  s.hashLo[ply + 1] = lo;
}

const shared = new SearchStack(2);

/** Number of legal moves; cheaper than building the list when only the count matters. */
export function legalMoveCount(position: Position): number {
  shared.load(0, position);
  return generate(shared, 0);
}

/**
 * All legal moves of the side to move, in a deterministic order (king, pawns, knights, bishops,
 * rooks, queens, castling; ascending from-square within a piece type; promotions N, B, R, Q).
 */
export function legalMoves(position: Position): Move[] {
  shared.load(0, position);
  const count = generate(shared, 0);
  const out: Move[] = [];
  for (let i = 0; i < count; i++) out.push(unpackMove(shared.moves[i] as number));
  return out;
}

function pieceTypeAt(position: Position, square: number, color: number): number {
  const half = square >> 5;
  const mask = 1 << (square & 31);
  for (let t = 0; t < 6; t++) {
    if (((position.board[color * 12 + t * 2 + half] as number) & mask) !== 0) return t;
  }
  return -1;
}

/**
 * Plays `move` and returns the new position; `position` is not modified. The move must be legal
 * (take it from `legalMoves`, or check with `isLegalMove`): this is not re-validated, because
 * replaying hundreds of millions of known-good games should not pay for it. Throws only when
 * there is no piece of the side to move on `move.from`.
 */
export function makeMove(position: Position, move: Move): Position {
  return step(position, move, null).position;
}

/**
 * `makeMove` that also carries the Zobrist hash: given `hash === hashPosition(position)`, returns
 * the child position and its hash with O(1) XORs instead of a rescan of the board. This is the
 * incremental update behind `GameState` (game.ts). The hash is trusted, not re-verified.
 */
export function makeMoveHashed(
  position: Position,
  hash: Hash64,
  move: Move,
): { readonly position: Position; readonly hash: Hash64 } {
  return step(position, move, hash);
}

function step(
  position: Position,
  move: Move,
  hash: Hash64 | null,
): { readonly position: Position; readonly hash: Hash64 } {
  const us = position.turn;
  const piece = pieceTypeAt(position, move.from, us);
  if (piece < 0) throw new RangeError(`no piece of the side to move on square ${move.from}`);
  const isCapture =
    move.flag === MoveFlag.EnPassant ||
    (move.flag !== MoveFlag.Castle && pieceTypeAt(position, move.to, us ^ 1) >= 0);
  shared.load(0, position);
  shared.trackHash = hash !== null;
  if (hash !== null) shared.setHash(0, hash);
  makeInto(shared, 0, packMove(move.from, move.to, move.promotion ?? 0, move.flag, piece));
  shared.trackHash = false;
  const next = shared.boards.slice(BOARD_WORDS, BOARD_WORDS * 2);
  const rook = (i: number) => {
    const f = shared.castling[4 + i] as number;
    return f < 0 ? null : f;
  };
  const ep = shared.ep[1] as number;
  return {
    position: {
      board: next,
      turn: (us ^ 1) as Color,
      castling: {
        white: { kingSide: rook(0), queenSide: rook(1) },
        black: { kingSide: rook(2), queenSide: rook(3) },
      },
      epSquare: ep < 0 ? null : ep,
      halfmoveClock: piece === Pawn || isCapture ? 0 : position.halfmoveClock + 1,
      fullmoveNumber: position.fullmoveNumber + (us === Color.Black ? 1 : 0),
    },
    hash: hash === null ? ZERO_HASH : shared.hashAt(1),
  };
}

/** True when `move` is one of the legal moves of `position`. */
export function isLegalMove(position: Position, move: Move): boolean {
  return legalMoves(position).some(
    (m) =>
      m.from === move.from &&
      m.to === move.to &&
      m.promotion === move.promotion &&
      m.flag === move.flag,
  );
}

/** The en-passant square only if the side to move really has a legal en-passant capture. */
export function legalEpSquare(position: Position): number | null {
  if (position.epSquare === null) return null;
  return legalMoves(position).some((m) => m.flag === MoveFlag.EnPassant) ? position.epSquare : null;
}

export function isCheck(position: Position): boolean {
  shared.load(0, position);
  return attackersOfKing(shared, 0, position.turn) > 0;
}

export function isCheckmate(position: Position): boolean {
  return isCheck(position) && legalMoveCount(position) === 0;
}

export function isStalemate(position: Position): boolean {
  return !isCheck(position) && legalMoveCount(position) === 0;
}
