//! `RocksDB`: C++ LSM tree with a merge operator, the incumbent from the architecture docs.

use rocksdb::{
    BlockBasedOptions, Cache, DB, DBCompressionType, IteratorMode, Options, WriteBatch,
    WriteOptions,
};

use super::{Config, Engine, Record};
use crate::encoding::{BoxError, Encoding};

#[derive(Debug)]
pub(super) struct Rocks {
    cfg: Config,
    db: Option<DB>,
}

fn open_db(cfg: &Config) -> Result<DB, BoxError> {
    let mut o = Options::default();
    o.create_if_missing(true);
    o.increase_parallelism(8);
    o.set_write_buffer_size(128 << 20);
    o.set_level_compaction_dynamic_level_bytes(true);
    o.set_compression_type(DBCompressionType::Lz4);
    o.set_bottommost_compression_type(DBCompressionType::Zstd);
    let mut t = BlockBasedOptions::default();
    t.set_block_cache(&Cache::new_lru_cache(cfg.cache_bytes));
    t.set_bloom_filter(10.0, false);
    t.set_cache_index_and_filter_blocks(true);
    o.set_block_based_table_factory(&t);
    // Merge operator: an append is one tiny write; lists are combined lazily on read and in compaction.
    let enc = cfg.encoding;
    let merge = move |_key: &[u8],
                      existing: Option<&[u8]>,
                      ops: &rocksdb::MergeOperands|
          -> Option<Vec<u8>> { merge_lists(enc, existing, ops).ok() };
    o.set_merge_operator_associative("posting-union", merge);
    Ok(DB::open(&o, &cfg.dir)?)
}

fn merge_lists(
    enc: Encoding,
    existing: Option<&[u8]>,
    ops: &rocksdb::MergeOperands,
) -> Result<Vec<u8>, BoxError> {
    let mut ids = match existing {
        Some(b) => enc.decode(b)?,
        None => Vec::new(),
    };
    for op in ops {
        ids.extend(enc.decode(op)?);
    }
    ids.sort_unstable();
    ids.dedup();
    enc.encode(&ids)
}

impl Rocks {
    pub(super) fn open(cfg: &Config) -> Result<Self, BoxError> {
        Ok(Self {
            cfg: cfg.clone(),
            db: Some(open_db(cfg)?),
        })
    }

    fn db(&self) -> Result<&DB, BoxError> {
        self.db.as_ref().ok_or_else(|| "closed".into())
    }

    fn write(
        &self,
        records: &mut dyn Iterator<Item = Record>,
        merge: bool,
    ) -> Result<(), BoxError> {
        let db = self.db()?;
        let mut wo = WriteOptions::default();
        wo.disable_wal(true);
        let mut batch = WriteBatch::default();
        for (k, v) in records {
            if merge {
                batch.merge(k.to_be_bytes(), v);
            } else {
                batch.put(k.to_be_bytes(), v);
            }
            if batch.len() >= 50_000 {
                db.write_opt(std::mem::take(&mut batch), &wo)?;
            }
        }
        db.write_opt(batch, &wo)?;
        Ok(())
    }
}

impl Engine for Rocks {
    fn name(&self) -> &'static str {
        "rocksdb"
    }

    fn bulk_load(&mut self, records: &mut dyn Iterator<Item = Record>) -> Result<(), BoxError> {
        self.write(records, false)
    }

    fn finish_load(&mut self) -> Result<(), BoxError> {
        let db = self.db()?;
        db.flush()?;
        db.compact_range::<&[u8], &[u8]>(None, None);
        Ok(())
    }

    fn append(&mut self, records: &mut dyn Iterator<Item = Record>) -> Result<(), BoxError> {
        self.write(records, true)?;
        // Include the flush in the measured cost so the number is comparable to the other engines.
        self.db()?.flush()?;
        Ok(())
    }

    fn get(&self, key: u64) -> Result<Option<Vec<u8>>, BoxError> {
        Ok(self.db()?.get(key.to_be_bytes())?)
    }

    fn scan(&self, start: u64, n: usize) -> Result<usize, BoxError> {
        let start = start.to_be_bytes();
        let mut bytes = 0;
        for item in self
            .db()?
            .iterator(IteratorMode::From(&start, rocksdb::Direction::Forward))
            .take(n)
        {
            bytes += item?.1.len();
        }
        Ok(bytes)
    }

    fn reopen(&mut self) -> Result<(), BoxError> {
        self.db = None;
        self.db = Some(open_db(&self.cfg)?);
        Ok(())
    }
}
