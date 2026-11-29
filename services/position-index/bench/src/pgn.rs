//! Streaming PGN replay: each game becomes the Zobrist hash of every position it reached.

use std::io::Read;
use std::ops::ControlFlow;

use pgn_reader::{RawTag, Reader, SanPlus, Visitor};
use shakmaty::zobrist::Zobrist64;
use shakmaty::{CastlingMode, Chess, EnPassantMode, Position, fen::Fen};

use crate::encoding::BoxError;

/// Counters from a replay run.
#[derive(Clone, Copy, Debug, Default)]
pub struct ReplayStats {
    /// Games accepted (legal, standard start position).
    pub games: u32,
    /// Games skipped (custom FEN or illegal move).
    pub skipped: u64,
    /// Moves played in accepted games.
    pub plies: u64,
}

struct Replay<'a, F: FnMut(u32, &[u64])> {
    hashes: Vec<u64>,
    max_ply: usize,
    on_game: &'a mut F,
    stats: ReplayStats,
}

impl<F: FnMut(u32, &[u64])> Replay<'_, F> {
    fn push(&mut self, pos: &Chess) {
        self.hashes
            .push(pos.zobrist_hash::<Zobrist64>(EnPassantMode::Legal).0);
    }
}

impl<F: FnMut(u32, &[u64])> Visitor for Replay<'_, F> {
    type Tags = Option<Chess>;
    type Movetext = Chess;
    type Output = ();

    fn begin_tags(&mut self) -> ControlFlow<Self::Output, Self::Tags> {
        ControlFlow::Continue(None)
    }

    fn tag(
        &mut self,
        tags: &mut Self::Tags,
        name: &[u8],
        value: RawTag<'_>,
    ) -> ControlFlow<Self::Output> {
        if name == b"FEN" {
            // Non-standard start position: skip the game (rare in Lichess standard dumps).
            let parsed = Fen::from_ascii(value.as_bytes())
                .ok()
                .and_then(|f| f.into_position(CastlingMode::Chess960).ok());
            if parsed.is_none() {
                self.stats.skipped += 1;
                return ControlFlow::Break(());
            }
            *tags = parsed;
        }
        ControlFlow::Continue(())
    }

    fn begin_movetext(&mut self, tags: Self::Tags) -> ControlFlow<Self::Output, Self::Movetext> {
        if tags.is_some() {
            self.stats.skipped += 1;
            return ControlFlow::Break(());
        }
        self.hashes.clear();
        let pos = Chess::default();
        self.push(&pos);
        ControlFlow::Continue(pos)
    }

    fn san(&mut self, pos: &mut Self::Movetext, san: SanPlus) -> ControlFlow<Self::Output> {
        if self.hashes.len() > self.max_ply {
            return ControlFlow::Continue(()); // ply limit reached: ignore the rest
        }
        if let Ok(m) = san.san.to_move(pos) {
            pos.play_unchecked(m);
            self.push(pos);
            ControlFlow::Continue(())
        } else {
            self.hashes.clear();
            self.stats.skipped += 1;
            ControlFlow::Break(())
        }
    }

    fn end_game(&mut self, _pos: Self::Movetext) -> Self::Output {
        if self.hashes.len() > 1 {
            (self.on_game)(self.stats.games, &self.hashes);
            self.stats.games += 1;
            self.stats.plies += (self.hashes.len() - 1) as u64;
        }
    }
}

/// Replays up to `max_games` games from `input`, calling `on_game(game_id, hashes)` for each.
/// `hashes[0]` is the start position, `hashes[n]` the position after ply `n`.
///
/// # Errors
/// Returns I/O errors from the reader.
pub fn replay<R: Read>(
    input: R,
    max_games: u32,
    max_ply: usize,
    mut on_game: impl FnMut(u32, &[u64]),
) -> Result<ReplayStats, BoxError> {
    let mut visitor = Replay {
        hashes: Vec::with_capacity(512),
        max_ply,
        on_game: &mut on_game,
        stats: ReplayStats::default(),
    };
    let mut reader = Reader::new(input);
    while visitor.stats.games < max_games {
        match reader.read_game(&mut visitor) {
            Ok(Some(())) => {}
            Ok(None) => break,
            // A truncated .zst (partial download) ends mid-frame: keep the games read so far.
            Err(e) if e.kind() == std::io::ErrorKind::UnexpectedEof => break,
            Err(e) => return Err(e.into()),
        }
    }
    Ok(visitor.stats)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn replays_two_games_and_skips_illegal() -> Result<(), BoxError> {
        let pgn = "[Event \"a\"]\n\n1. e4 e5 2. Nf3 *\n\n[Event \"b\"]\n\n1. e4 e5 2. Nf6 *\n\n[Event \"c\"]\n\n1. d4 *\n";
        let mut seen: Vec<Vec<u64>> = Vec::new();
        let stats = replay(pgn.as_bytes(), 10, usize::MAX, |_, h| seen.push(h.to_vec()))?;
        assert_eq!((stats.games, stats.skipped, stats.plies), (2, 1, 4));
        assert_eq!(seen[0].len(), 4);
        // Both games start at the same position.
        assert_eq!(seen[0][0], seen[1][0]);
        Ok(())
    }

    #[test]
    fn start_position_hash_matches_polyglot() -> Result<(), BoxError> {
        let mut first = 0;
        replay("1. e4 *".as_bytes(), 1, usize::MAX, |_, h| first = h[0])?;
        assert_eq!(first, 0x463b_9618_1691_fc9c);
        Ok(())
    }

    #[test]
    fn ply_limit_truncates() -> Result<(), BoxError> {
        let mut len = 0;
        replay("1. e4 e5 2. Nf3 Nc6 *".as_bytes(), 1, 2, |_, h| {
            len = h.len();
        })?;
        assert_eq!(len, 3);
        Ok(())
    }
}
