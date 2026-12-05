//! redb: pure-Rust copy-on-write B-tree (LMDB-like), single writer, no compression.

use redb::{Database, ReadableDatabase, TableDefinition};

use super::{Config, Engine, Record, read_modify_write};
use crate::encoding::BoxError;

const TABLE: TableDefinition<u64, &[u8]> = TableDefinition::new("pos");

#[derive(Debug)]
pub(super) struct Redb {
    cfg: Config,
    db: Option<Database>,
}

fn open_db(cfg: &Config) -> Result<Database, BoxError> {
    let mut b = Database::builder();
    b.set_cache_size(cfg.cache_bytes);
    Ok(b.create(cfg.dir.join("pos.redb"))?)
}

impl Redb {
    pub(super) fn open(cfg: &Config) -> Result<Self, BoxError> {
        Ok(Self {
            cfg: cfg.clone(),
            db: Some(open_db(cfg)?),
        })
    }

    fn db(&self) -> Result<&Database, BoxError> {
        self.db.as_ref().ok_or_else(|| "closed".into())
    }

    fn put(&self, batch: &[Record]) -> Result<(), BoxError> {
        let txn = self.db()?.begin_write()?;
        {
            let mut t = txn.open_table(TABLE)?;
            for (k, v) in batch {
                t.insert(*k, v.as_slice())?;
            }
        }
        txn.commit()?;
        Ok(())
    }
}

impl Engine for Redb {
    fn name(&self) -> &'static str {
        "redb"
    }

    fn bulk_load(&mut self, records: &mut dyn Iterator<Item = Record>) -> Result<(), BoxError> {
        let mut batch = Vec::with_capacity(500_000);
        for r in records {
            batch.push(r);
            if batch.len() == 500_000 {
                self.put(&batch)?;
                batch.clear();
            }
        }
        self.put(&batch)
    }

    fn finish_load(&mut self) -> Result<(), BoxError> {
        if let Some(db) = self.db.as_mut() {
            // compact() does bounded work per call; repeat until nothing more can be reclaimed.
            while db.compact()? {}
        }
        Ok(())
    }

    fn append(&mut self, records: &mut dyn Iterator<Item = Record>) -> Result<(), BoxError> {
        let cfg = self.cfg.clone();
        read_modify_write(&*self, &cfg, records, |b| self.put(b))
    }

    fn get(&self, key: u64) -> Result<Option<Vec<u8>>, BoxError> {
        let txn = self.db()?.begin_read()?;
        let t = txn.open_table(TABLE)?;
        Ok(t.get(key)?.map(|v| v.value().to_vec()))
    }

    fn scan(&self, start: u64, n: usize) -> Result<usize, BoxError> {
        let txn = self.db()?.begin_read()?;
        let t = txn.open_table(TABLE)?;
        let mut bytes = 0;
        for item in t.range(start..)?.take(n) {
            bytes += item?.1.value().len();
        }
        Ok(bytes)
    }

    fn reopen(&mut self) -> Result<(), BoxError> {
        self.db = None;
        self.db = Some(open_db(&self.cfg)?);
        Ok(())
    }
}
