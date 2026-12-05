//! Baseline: one immutable sorted file plus an in-memory sparse ("fence") index.
//!
//! This is the lower bound for size and lookup cost: no compaction, no WAL, no bloom filters.
//! The price is that it cannot be updated in place, so `append` is unsupported (a real
//! deployment would write a new generation and merge).

use std::fs::{self, File};
use std::io::{BufWriter, Write};
use std::os::unix::fs::FileExt;

use super::{Config, Engine, Record};
use crate::encoding::BoxError;

const BLOCK_RECORDS: usize = 128;

#[derive(Debug)]
pub(super) struct SortedFile {
    cfg: Config,
    file: Option<File>,
    /// `(first key of block, byte offset)` for every `BLOCK_RECORDS`-th record.
    fence: Vec<(u64, u64)>,
    len: u64,
}

impl SortedFile {
    pub(super) fn open(cfg: &Config) -> Result<Self, BoxError> {
        let mut s = Self {
            cfg: cfg.clone(),
            file: None,
            fence: Vec::new(),
            len: 0,
        };
        if cfg.dir.join("data.bin").exists() {
            s.reopen()?;
        }
        Ok(s)
    }

    fn read_range(&self, from: u64, to: u64) -> Result<Vec<u8>, BoxError> {
        let file = self.file.as_ref().ok_or("not loaded")?;
        let mut buf = vec![0u8; (to - from) as usize];
        file.read_exact_at(&mut buf, from)?;
        Ok(buf)
    }

    fn block_end(&self, i: usize) -> u64 {
        self.fence.get(i + 1).map_or(self.len, |f| f.1)
    }
}

fn next_record(buf: &[u8], at: usize) -> Option<(u64, &[u8], usize)> {
    let key = u64::from_be_bytes(buf.get(at..at + 8)?.try_into().ok()?);
    let len = u32::from_le_bytes(buf.get(at + 8..at + 12)?.try_into().ok()?) as usize;
    let value = buf.get(at + 12..at + 12 + len)?;
    Some((key, value, at + 12 + len))
}

impl Engine for SortedFile {
    fn name(&self) -> &'static str {
        "sortedfile"
    }

    fn bulk_load(&mut self, records: &mut dyn Iterator<Item = Record>) -> Result<(), BoxError> {
        let mut w = BufWriter::with_capacity(1 << 20, File::create(self.cfg.dir.join("data.bin"))?);
        let mut fence = Vec::new();
        let mut off = 0u64;
        for (i, (key, value)) in records.enumerate() {
            if i % BLOCK_RECORDS == 0 {
                fence.push((key, off));
            }
            w.write_all(&key.to_be_bytes())?;
            w.write_all(&(value.len() as u32).to_le_bytes())?;
            w.write_all(&value)?;
            off += 12 + value.len() as u64;
        }
        w.into_inner()
            .map_err(std::io::IntoInnerError::into_error)?
            .sync_all()?;
        let mut f = Vec::with_capacity(fence.len() * 16 + 8);
        f.extend_from_slice(&off.to_le_bytes());
        for (k, o) in fence {
            f.extend_from_slice(&k.to_be_bytes());
            f.extend_from_slice(&o.to_le_bytes());
        }
        fs::write(self.cfg.dir.join("fence.bin"), f)?;
        self.reopen()
    }

    fn finish_load(&mut self) -> Result<(), BoxError> {
        Ok(())
    }

    fn supports_append(&self) -> bool {
        false
    }

    fn append(&mut self, _records: &mut dyn Iterator<Item = Record>) -> Result<(), BoxError> {
        Err("unsupported: immutable file, needs a full rewrite".into())
    }

    fn get(&self, key: u64) -> Result<Option<Vec<u8>>, BoxError> {
        let i = self.fence.partition_point(|f| f.0 <= key);
        if i == 0 {
            return Ok(None);
        }
        let i = i - 1;
        let buf = self.read_range(self.fence[i].1, self.block_end(i))?;
        let mut at = 0;
        while let Some((k, v, next)) = next_record(&buf, at) {
            if k == key {
                return Ok(Some(v.to_vec()));
            }
            if k > key {
                break;
            }
            at = next;
        }
        Ok(None)
    }

    fn scan(&self, start: u64, n: usize) -> Result<usize, BoxError> {
        let mut i = self
            .fence
            .partition_point(|f| f.0 <= start)
            .saturating_sub(1);
        let (mut seen, mut bytes) = (0, 0);
        while seen < n && i < self.fence.len() {
            let buf = self.read_range(self.fence[i].1, self.block_end(i))?;
            let mut at = 0;
            while let Some((k, v, next)) = next_record(&buf, at) {
                if k >= start && seen < n {
                    seen += 1;
                    bytes += v.len();
                }
                at = next;
            }
            i += 1;
        }
        Ok(bytes)
    }

    fn reopen(&mut self) -> Result<(), BoxError> {
        self.file = None;
        let raw = fs::read(self.cfg.dir.join("fence.bin"))?;
        self.len = u64::from_le_bytes(raw[..8].try_into()?);
        self.fence = raw[8..]
            .as_chunks::<16>()
            .0
            .iter()
            .map(|c| {
                Ok((
                    u64::from_be_bytes(c[..8].try_into()?),
                    u64::from_le_bytes(c[8..].try_into()?),
                ))
            })
            .collect::<Result<_, BoxError>>()?;
        self.file = Some(File::open(self.cfg.dir.join("data.bin"))?);
        Ok(())
    }
}
