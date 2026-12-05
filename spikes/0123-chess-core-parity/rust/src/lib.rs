//! The three things TypeScript and Rust must agree on bit for bit, written with shakmaty:
//! legal-move order (via a canonical sort), Zobrist hashes (two flavours) and move indices.

use std::io::Read;
use std::ops::ControlFlow;

use pgn_reader::{RawTag, Reader, SanPlus, Visitor};
use shakmaty::fen::Fen;
use shakmaty::zobrist::Zobrist64;
use shakmaty::{CastlingMode, Chess, EnPassantMode, Move, Position, Role};

#[cfg(target_arch = "wasm32")]
mod wasm;

/// Language-neutral move order: `(from * 64 + to) * 8 + promotion`, squares a1 = 0 .. h8 = 63,
/// promotion 0 none, 1 knight, 2 bishop, 3 rook, 4 queen. Castling is king-takes-own-rook, so
/// `to` is the rook's square (unique in Chess960 too). Any generator order sorts to the same list.
#[must_use]
pub fn canonical_key(m: &Move) -> u32 {
    let (from, to, promotion) = match *m {
        Move::Normal {
            from,
            to,
            promotion,
            ..
        } => (from, to, promotion),
        Move::EnPassant { from, to } => (from, to, None),
        Move::Castle { king, rook } => (king, rook, None),
        Move::Put { to, .. } => (to, to, None), // crazyhouse drops: not used by Kingside
    };
    let p = match promotion {
        Some(Role::Knight) => 1,
        Some(Role::Bishop) => 2,
        Some(Role::Rook) => 3,
        Some(Role::Queen) => 4,
        _ => 0,
    };
    (u32::from(from) * 64 + u32::from(to)) * 8 + p
}

/// Legal moves in canonical order.
#[must_use]
pub fn canonical_moves(pos: &Chess) -> Vec<Move> {
    let mut moves: Vec<Move> = pos.legal_moves().into_iter().collect();
    moves.sort_by_key(canonical_key);
    moves
}

/// Parses any FEN, X-FEN or Shredder-FEN (Chess960 castling mode reads all three).
#[must_use]
pub fn parse_fen(fen: &str) -> Option<Chess> {
    Fen::from_ascii(fen.trim().as_bytes())
        .ok()?
        .into_position(CastlingMode::Chess960)
        .ok()
}

/// Like `parse_fen`, but also builds positions that are well-formed yet unreachable (too much
/// material, impossible checks), which chess-core's `parseFen` accepts and leaves to `isValid()`.
/// A position whose side NOT to move is in check cannot be built at all.
#[must_use]
pub fn parse_fen_unchecked(fen: &str) -> Option<Chess> {
    Fen::from_ascii(fen.trim().as_bytes())
        .ok()?
        .into_position(CastlingMode::Chess960)
        .or_else(shakmaty::PositionError::ignore_too_much_material)
        .or_else(shakmaty::PositionError::ignore_impossible_check)
        .ok()
}

/// FIDE identity (en passant counts only if a legal capture exists). Equals chess-core's
/// `repetitionKey(p, hashPosition(p))` and is what the position index stores.
#[must_use]
pub fn legal_hash(pos: &Chess) -> u64 {
    pos.zobrist_hash::<Zobrist64>(EnPassantMode::Legal).0
}

/// Polyglot book key (en passant counts if an enemy pawn is adjacent). Equals chess-core's
/// `hashPosition(p)`.
#[must_use]
pub fn polyglot_hash(pos: &Chess) -> u64 {
    pos.zobrist_hash::<Zobrist64>(EnPassantMode::PseudoLegal).0
}

#[must_use]
pub fn perft(pos: &Chess, depth: u32) -> u64 {
    shakmaty::perft(pos, depth)
}

/// Totals of a replay. `checksum` folds every position's legal hash and every move's canonical
/// index in game order, so TypeScript can prove it computed the very same values.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct ReplaySummary {
    pub games: u32,
    pub plies: u64,
    pub checksum: u64,
    /// Positions where the Polyglot and the legal hash differ (pseudo-legal-only en passant).
    pub hash_flavour_differs: u64,
    pub max_legal_moves: u32,
}

#[must_use]
pub fn fold(acc: u64, value: u64) -> u64 {
    (acc ^ value).wrapping_mul(0x0100_0000_01b3)
}

struct Replay {
    summary: ReplaySummary,
}

impl Replay {
    fn see(&mut self, pos: &Chess) {
        let legal = legal_hash(pos);
        if legal != polyglot_hash(pos) {
            self.summary.hash_flavour_differs += 1;
        }
        self.summary.checksum = fold(self.summary.checksum, legal);
    }
}

impl Visitor for Replay {
    type Tags = bool;
    type Movetext = Chess;
    type Output = ();

    fn begin_tags(&mut self) -> ControlFlow<Self::Output, Self::Tags> {
        ControlFlow::Continue(false)
    }

    fn tag(&mut self, custom: &mut bool, name: &[u8], _v: RawTag<'_>) -> ControlFlow<()> {
        if name == b"FEN" {
            *custom = true;
        }
        ControlFlow::Continue(())
    }

    fn begin_movetext(&mut self, custom: bool) -> ControlFlow<(), Chess> {
        if custom {
            return ControlFlow::Break(()); // standard starts only, like the TS side
        }
        let pos = Chess::default();
        self.see(&pos);
        ControlFlow::Continue(pos)
    }

    fn san(&mut self, pos: &mut Chess, san: SanPlus) -> ControlFlow<()> {
        let Ok(m) = san.san.to_move(pos) else {
            return ControlFlow::Break(());
        };
        let moves = canonical_moves(pos);
        let len = u32::try_from(moves.len()).unwrap_or(u32::MAX);
        self.summary.max_legal_moves = self.summary.max_legal_moves.max(len);
        let index = moves.iter().position(|x| *x == m).unwrap_or(usize::MAX);
        self.summary.checksum = fold(self.summary.checksum, index as u64);
        pos.play_unchecked(m);
        self.see(pos);
        self.summary.plies += 1;
        ControlFlow::Continue(())
    }

    fn begin_variation(&mut self, _pos: &mut Chess) -> ControlFlow<(), pgn_reader::Skip> {
        ControlFlow::Continue(pgn_reader::Skip(true)) // mainline only
    }

    fn end_game(&mut self, _pos: Chess) {
        self.summary.games += 1;
    }
}

/// Replays the mainline of up to `max_games` standard-start games: parse SAN, find the canonical
/// index of each move, play it, hash the result.
pub fn replay<R: Read>(input: R, max_games: u32) -> std::io::Result<ReplaySummary> {
    let mut visitor = Replay {
        summary: ReplaySummary::default(),
    };
    let mut reader = Reader::new(input);
    while visitor.summary.games < max_games {
        if reader.read_game(&mut visitor)?.is_none() {
            break;
        }
    }
    Ok(visitor.summary)
}
