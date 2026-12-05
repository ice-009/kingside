//! The on-disk handoff between `prepare` (parse PGN once) and `bench` (load engines many times).
//!
//! Layout: 8-byte magic, `u32` games, `u64` plies, `u64` entries, then records sorted by hash:
//! `[hash: u64 LE][len: u32 LE][game ids: u32 LE x len]`.

use std::fs::File;
use std::io::{BufReader, BufWriter, Read, Seek, SeekFrom, Write};
use std::path::Path;

use crate::encoding::BoxError;

const MAGIC: &[u8; 8] = b"KSPIDX01";

/// Counters stored in the header.
#[derive(Clone, Copy, Debug, Default)]
pub struct Header {
    /// Games indexed.
    pub games: u32,
    /// Total plies (moves) across games.
    pub plies: u64,
    /// Total `(position, game)` postings after per-game dedup.
    pub entries: u64,
}

/// Sorts and deduplicates `(hash, game)` pairs, then writes grouped records.
///
/// # Errors
/// Returns I/O errors from writing the file.
pub fn write(
    path: &Path,
    mut pairs: Vec<(u64, u32)>,
    games: u32,
    plies: u64,
) -> Result<Header, BoxError> {
    pairs.sort_unstable();
    pairs.dedup();
    let mut w = BufWriter::with_capacity(1 << 20, File::create(path)?);
    w.write_all(MAGIC)?;
    w.write_all(&[0u8; 20])?; // header placeholder, patched below
    let mut i = 0;
    while i < pairs.len() {
        let h = pairs[i].0;
        let mut j = i;
        while j < pairs.len() && pairs[j].0 == h {
            j += 1;
        }
        w.write_all(&h.to_le_bytes())?;
        w.write_all(&((j - i) as u32).to_le_bytes())?;
        for p in &pairs[i..j] {
            w.write_all(&p.1.to_le_bytes())?;
        }
        i = j;
    }
    let header = Header {
        games,
        plies,
        entries: pairs.len() as u64,
    };
    let mut f = w
        .into_inner()
        .map_err(std::io::IntoInnerError::into_error)?;
    f.seek(SeekFrom::Start(8))?;
    f.write_all(&header.games.to_le_bytes())?;
    f.write_all(&header.plies.to_le_bytes())?;
    f.write_all(&header.entries.to_le_bytes())?;
    f.sync_all()?;
    Ok(header)
}

/// Streaming reader over the grouped records.
#[derive(Debug)]
pub struct Reader {
    inner: BufReader<File>,
    /// Header counters.
    pub header: Header,
}

impl Reader {
    /// Opens a dataset file.
    ///
    /// # Errors
    /// Returns an error for I/O failures or a wrong magic.
    pub fn open(path: &Path) -> Result<Self, BoxError> {
        let mut inner = BufReader::with_capacity(1 << 20, File::open(path)?);
        let mut head = [0u8; 28];
        inner.read_exact(&mut head)?;
        if &head[..8] != MAGIC {
            return Err("not a kingside position dataset".into());
        }
        let header = Header {
            games: u32::from_le_bytes(head[8..12].try_into()?),
            plies: u64::from_le_bytes(head[12..20].try_into()?),
            entries: u64::from_le_bytes(head[20..28].try_into()?),
        };
        Ok(Self { inner, header })
    }
}

impl Iterator for Reader {
    type Item = (u64, Vec<u32>);

    fn next(&mut self) -> Option<Self::Item> {
        let mut head = [0u8; 12];
        self.inner.read_exact(&mut head).ok()?;
        let hash = u64::from_le_bytes(head[..8].try_into().ok()?);
        let len = u32::from_le_bytes(head[8..].try_into().ok()?) as usize;
        let mut raw = vec![0u8; len * 4];
        self.inner.read_exact(&mut raw).ok()?;
        let ids = raw
            .as_chunks::<4>()
            .0
            .iter()
            .map(|c| u32::from_le_bytes(*c))
            .collect();
        Some((hash, ids))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip_groups_and_dedups() -> Result<(), BoxError> {
        let dir = tempfile::tempdir()?;
        let path = dir.path().join("d.bin");
        let h = write(&path, vec![(9, 2), (3, 1), (9, 0), (9, 2)], 3, 7)?;
        assert_eq!((h.games, h.plies, h.entries), (3, 7, 3));
        let r = Reader::open(&path)?;
        assert_eq!(r.header.entries, 3);
        assert_eq!(r.collect::<Vec<_>>(), vec![(3, vec![1]), (9, vec![0, 2])]);
        Ok(())
    }
}
