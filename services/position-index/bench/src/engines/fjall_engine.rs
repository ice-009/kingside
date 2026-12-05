//! fjall: pure-Rust LSM tree (LSM like `RocksDB`, lz4 blocks by default).

use fjall::{Database, Keyspace, KeyspaceCreateOptions};

use super::{Config, Engine, Record, read_modify_write};
use crate::encoding::BoxError;

#[allow(
    missing_debug_implementations,
    reason = "fjall handles do not implement Debug"
)]
pub(super) struct Fjall {
    cfg: Config,
    open: Option<(Database, Keyspace)>,
}

fn open_db(cfg: &Config) -> Result<(Database, Keyspace), BoxError> {
    let db = Database::builder(&cfg.dir)
        .cache_size(cfg.cache_bytes as u64)
        .open()?;
    let ks = db.keyspace("pos", KeyspaceCreateOptions::default)?;
    Ok((db, ks))
}

impl Fjall {
    pub(super) fn open(cfg: &Config) -> Result<Self, BoxError> {
        Ok(Self {
            cfg: cfg.clone(),
            open: Some(open_db(cfg)?),
        })
    }

    fn handles(&self) -> Result<&(Database, Keyspace), BoxError> {
        self.open.as_ref().ok_or_else(|| "closed".into())
    }

    fn put(&self, batch: &[Record]) -> Result<(), BoxError> {
        for (k, v) in batch {
            self.handles()?.1.insert(k.to_be_bytes(), v.as_slice())?;
        }
        Ok(())
    }
}

impl Engine for Fjall {
    fn name(&self) -> &'static str {
        "fjall"
    }

    fn bulk_load(&mut self, records: &mut dyn Iterator<Item = Record>) -> Result<(), BoxError> {
        // Keys arrive sorted, so use fjall's ingestion path (writes tables directly, skips the memtable).
        let mut ingest = self.handles()?.1.start_ingestion()?;
        for (k, v) in records {
            ingest.write(k.to_be_bytes(), v)?;
        }
        ingest.finish()?;
        Ok(())
    }

    fn finish_load(&mut self) -> Result<(), BoxError> {
        let (db, ks) = self.handles()?;
        ks.major_compact()?;
        db.persist(fjall::PersistMode::SyncAll)?;
        Ok(())
    }

    fn append(&mut self, records: &mut dyn Iterator<Item = Record>) -> Result<(), BoxError> {
        let cfg = self.cfg.clone();
        read_modify_write(&*self, &cfg, records, |b| self.put(b))
    }

    fn get(&self, key: u64) -> Result<Option<Vec<u8>>, BoxError> {
        Ok(self
            .handles()?
            .1
            .get(key.to_be_bytes())?
            .map(|v| v.to_vec()))
    }

    fn scan(&self, start: u64, n: usize) -> Result<usize, BoxError> {
        let mut bytes = 0;
        for g in self.handles()?.1.range(start.to_be_bytes()..).take(n) {
            bytes += fjall::Guard::value(g)?.len();
        }
        Ok(bytes)
    }

    fn reopen(&mut self) -> Result<(), BoxError> {
        if let Some((db, _)) = self.open.take() {
            db.persist(fjall::PersistMode::SyncAll)?;
        }
        self.open = Some(open_db(&self.cfg)?);
        Ok(())
    }
}
