//! Storage engines under test, behind one small trait.

use std::fs;
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};

use crate::encoding::{BoxError, Encoding};

mod fjall_engine;
mod redb_engine;
#[cfg(feature = "rocksdb")]
mod rocks;
mod sorted_file;
mod sqlite_engine;

/// One record: position hash and its encoded posting list (or, for appends, the encoded new IDs).
pub type Record = (u64, Vec<u8>);

/// Settings shared by every engine so the comparison is fair.
#[derive(Clone, Debug)]
pub struct Config {
    /// Directory the engine owns.
    pub dir: PathBuf,
    /// Posting-list encoding (needed by merge operators).
    pub encoding: Encoding,
    /// Block/page cache budget in bytes.
    pub cache_bytes: usize,
}

/// The operations the benchmark needs from a key-value engine keyed by a 64-bit hash.
pub trait Engine {
    /// Display name.
    fn name(&self) -> &'static str;
    /// Loads records already sorted by ascending key (initial build).
    ///
    /// # Errors
    /// Engine-specific failures.
    fn bulk_load(&mut self, records: &mut dyn Iterator<Item = Record>) -> Result<(), BoxError>;
    /// Makes data durable and compacts to a steady state.
    ///
    /// # Errors
    /// Engine-specific failures.
    fn finish_load(&mut self) -> Result<(), BoxError>;
    /// Whether [`Engine::append`] works (the immutable sorted file cannot).
    fn supports_append(&self) -> bool {
        true
    }
    /// Appends new IDs to existing lists (`records` carry the encoded new IDs only).
    ///
    /// # Errors
    /// Engine-specific failures, or `Unsupported` for engines without an update path.
    fn append(&mut self, records: &mut dyn Iterator<Item = Record>) -> Result<(), BoxError>;
    /// Point lookup.
    ///
    /// # Errors
    /// Engine-specific failures.
    fn get(&self, key: u64) -> Result<Option<Vec<u8>>, BoxError>;
    /// Reads up to `n` consecutive entries starting at `start`; returns value bytes seen.
    ///
    /// # Errors
    /// Engine-specific failures.
    fn scan(&self, start: u64, n: usize) -> Result<usize, BoxError>;
    /// Closes and reopens the database, dropping the engine's own caches (the OS page cache stays warm).
    ///
    /// # Errors
    /// Engine-specific failures.
    fn reopen(&mut self) -> Result<(), BoxError>;
}

/// Names accepted by `--engine`.
pub const ALL: &[&str] = &["rocksdb", "redb", "fjall", "sqlite", "sortedfile"];

/// Opens (creating if needed) an engine by name.
///
/// # Errors
/// Returns an error for an unknown name, a name compiled out, or engine failures.
pub fn open(name: &str, cfg: &Config) -> Result<Box<dyn Engine>, BoxError> {
    fs::create_dir_all(&cfg.dir)?;
    match name {
        "redb" => Ok(Box::new(redb_engine::Redb::open(cfg)?)),
        "fjall" => Ok(Box::new(fjall_engine::Fjall::open(cfg)?)),
        "sqlite" => Ok(Box::new(sqlite_engine::Sqlite::open(cfg)?)),
        "sortedfile" => Ok(Box::new(sorted_file::SortedFile::open(cfg)?)),
        #[cfg(feature = "rocksdb")]
        "rocksdb" => Ok(Box::new(rocks::Rocks::open(cfg)?)),
        #[cfg(not(feature = "rocksdb"))]
        "rocksdb" => Err("rebuild with `--features rocksdb` (needs libclang, see README)".into()),
        other => Err(format!("unknown engine {other:?}; choose one of {ALL:?}").into()),
    }
}

/// Disk space actually allocated (512-byte blocks, so sparse preallocation is not counted) by every file under `dir`.
///
/// # Errors
/// I/O errors while walking.
pub fn dir_size(dir: &Path) -> Result<u64, BoxError> {
    let mut total = 0;
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let meta = entry.metadata()?;
        total += if meta.is_dir() {
            dir_size(&entry.path())?
        } else {
            meta.blocks() * 512
        };
    }
    Ok(total)
}

/// Read-modify-write append used by engines without a native merge operator.
///
/// # Errors
/// Propagates lookup, decode and write failures.
pub fn read_modify_write(
    engine: &dyn Engine,
    cfg: &Config,
    records: &mut dyn Iterator<Item = Record>,
    mut put: impl FnMut(&[Record]) -> Result<(), BoxError>,
) -> Result<(), BoxError> {
    let mut batch: Vec<Record> = Vec::with_capacity(10_000);
    for (key, operand) in records {
        let new_ids = cfg.encoding.decode(&operand)?;
        let existing = engine.get(key)?;
        batch.push((key, cfg.encoding.merge(existing.as_deref(), &new_ids)?));
        if batch.len() == 10_000 {
            put(&batch)?;
            batch.clear();
        }
    }
    put(&batch)
}
