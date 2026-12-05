//! Harness self-check: the index must answer exactly like a brute-force scan.
//!
//! Generates deterministic pseudo-random legal games (no downloads), indexes them through the
//! same dataset/build/engine path the benchmark uses (bulk load, then incremental append), and
//! compares every lookup with a linear scan over the raw per-game hash lists.

use std::collections::{BTreeSet, HashMap};
use std::path::Path;

use shakmaty::zobrist::Zobrist64;
use shakmaty::{Chess, EnPassantMode, Position};

use crate::dataset;
use crate::encoding::{BoxError, Encoding};
use crate::engines::{self, Config};
use crate::runner;

/// Deterministic random legal games: the Zobrist hash of every position, per game.
#[must_use]
pub fn random_games(n: u32, seed: u64) -> Vec<Vec<u64>> {
    let mut state = seed | 1;
    let mut next = move || {
        state ^= state << 13;
        state ^= state >> 7;
        state ^= state << 17;
        state
    };
    (0..n)
        .map(|_| {
            let mut pos = Chess::default();
            let mut hashes = vec![pos.zobrist_hash::<Zobrist64>(EnPassantMode::Legal).0];
            let max_plies = 10 + (next() % 70) as usize;
            while hashes.len() <= max_plies && !pos.is_game_over() {
                let moves = pos.legal_moves();
                let m = moves[(next() % moves.len() as u64) as usize];
                pos.play_unchecked(m);
                hashes.push(pos.zobrist_hash::<Zobrist64>(EnPassantMode::Legal).0);
            }
            hashes
        })
        .collect()
}

/// Indexes `games` in `engine` under `dir` and checks every answer against a brute-force scan.
/// The last tenth of the games goes through the append path (when the engine supports it).
///
/// # Errors
/// Returns an error describing the first mismatch, or any engine failure.
pub fn run(
    engine: &str,
    dir: &Path,
    games: &[Vec<u64>],
    encoding: Encoding,
) -> Result<usize, BoxError> {
    let pairs: Vec<(u64, u32)> = games
        .iter()
        .enumerate()
        .flat_map(|(g, hs)| hs.iter().map(move |&h| (h, g as u32)))
        .collect();
    std::fs::create_dir_all(dir)?;
    let data = dir.join("selfcheck.dat");
    dataset::write(&data, pairs, games.len() as u32, 0)?;

    let cfg = Config {
        dir: dir.join("db"),
        encoding,
        cache_bytes: 64 << 20,
    };
    let mut e = engines::open(engine, &cfg)?;
    runner::build(e.as_mut(), &cfg, &data, (games.len() / 10) as u32)?;
    e.reopen()?;

    // Ground truth by brute force: scan every game for the key.
    let mut keys: Vec<u64> = games
        .iter()
        .flatten()
        .copied()
        .collect::<BTreeSet<_>>()
        .into_iter()
        .collect();
    let all = keys.len();
    keys.truncate(all); // every key is checked against the engine; brute force is sampled below
    let mut by_key: HashMap<u64, Vec<u32>> = HashMap::new();
    for (g, hs) in games.iter().enumerate() {
        for &h in hs {
            let v = by_key.entry(h).or_default();
            if v.last() != Some(&(g as u32)) {
                v.push(g as u32);
            }
        }
    }
    for &k in &keys {
        let got = encoding.decode(&e.get(k)?.ok_or_else(|| format!("{k:016x} missing"))?)?;
        if got != by_key[&k] {
            return Err(format!("{k:016x}: index {got:?} != expected {:?}", by_key[&k]).into());
        }
    }
    // Literal linear scan for a sample of keys, independent of the hash-map shortcut above.
    for &k in keys.iter().step_by(37) {
        let scan: Vec<u32> = games
            .iter()
            .enumerate()
            .filter(|(_, hs)| hs.contains(&k))
            .map(|(g, _)| g as u32)
            .collect();
        let got = encoding.decode(&e.get(k)?.ok_or("missing")?)?;
        if got != scan {
            return Err(format!("{k:016x}: index {got:?} != brute force {scan:?}").into());
        }
    }
    if e.get(0xdead_beef_dead_beef)?.is_some() {
        return Err("absent key returned a list".into());
    }
    if e.scan(0, 10)? == 0 {
        return Err("scan returned nothing".into());
    }
    Ok(keys.len())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn check(engine: &str, encoding: Encoding) -> Result<(), BoxError> {
        let dir = tempfile::tempdir()?;
        let games = random_games(1000, 42);
        let n = run(engine, dir.path(), &games, encoding)?;
        assert!(n > 10_000, "expected many distinct positions, got {n}");
        Ok(())
    }

    #[test]
    fn generator_is_deterministic_and_legal_looking() {
        let a = random_games(5, 7);
        assert_eq!(a, random_games(5, 7));
        assert!(a.iter().all(|g| g.len() > 1));
    }

    #[test]
    fn redb_matches_brute_force() -> Result<(), BoxError> {
        check("redb", Encoding::Varint)
    }

    #[test]
    fn fjall_matches_brute_force() -> Result<(), BoxError> {
        check("fjall", Encoding::Varint)
    }

    #[test]
    fn sqlite_matches_brute_force() -> Result<(), BoxError> {
        check("sqlite", Encoding::Roaring)
    }

    #[test]
    fn sorted_file_matches_brute_force() -> Result<(), BoxError> {
        check("sortedfile", Encoding::Varint)
    }

    #[cfg(feature = "rocksdb")]
    #[test]
    fn rocksdb_matches_brute_force() -> Result<(), BoxError> {
        check("rocksdb", Encoding::Varint)?;
        check("rocksdb", Encoding::Roaring)
    }
}
