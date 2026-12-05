//! `SQLite` baseline: a rowid table whose integer primary key is the hash (clustered B-tree).

use rusqlite::{Connection, params};

use super::{Config, Engine, Record, read_modify_write};
use crate::encoding::BoxError;

#[derive(Debug)]
pub(super) struct Sqlite {
    cfg: Config,
    conn: Connection,
}

/// Maps `u64` to `i64` preserving order (flip the sign bit).
fn sk(k: u64) -> i64 {
    (k ^ (1 << 63)) as i64
}

fn open_conn(cfg: &Config) -> Result<Connection, BoxError> {
    let conn = Connection::open(cfg.dir.join("pos.sqlite"))?;
    // Benchmark settings: no journal, no fsync per statement, same cache budget as the others.
    conn.execute_batch(&format!(
        "PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF; PRAGMA cache_size=-{}; \
         CREATE TABLE IF NOT EXISTS pos (k INTEGER PRIMARY KEY, v BLOB NOT NULL);",
        cfg.cache_bytes / 1024
    ))?;
    Ok(conn)
}

impl Sqlite {
    pub(super) fn open(cfg: &Config) -> Result<Self, BoxError> {
        Ok(Self {
            cfg: cfg.clone(),
            conn: open_conn(cfg)?,
        })
    }

    fn put(&self, batch: &[Record]) -> Result<(), BoxError> {
        let tx = self.conn.unchecked_transaction()?;
        {
            let mut st = tx.prepare_cached("INSERT OR REPLACE INTO pos (k, v) VALUES (?1, ?2)")?;
            for (k, v) in batch {
                st.execute(params![sk(*k), v])?;
            }
        }
        tx.commit()?;
        Ok(())
    }
}

impl Engine for Sqlite {
    fn name(&self) -> &'static str {
        "sqlite"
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
        Ok(())
    }

    fn append(&mut self, records: &mut dyn Iterator<Item = Record>) -> Result<(), BoxError> {
        let cfg = self.cfg.clone();
        read_modify_write(&*self, &cfg, records, |b| self.put(b))
    }

    fn get(&self, key: u64) -> Result<Option<Vec<u8>>, BoxError> {
        let mut st = self.conn.prepare_cached("SELECT v FROM pos WHERE k = ?1")?;
        let mut rows = st.query(params![sk(key)])?;
        Ok(rows.next()?.map(|r| r.get::<_, Vec<u8>>(0)).transpose()?)
    }

    fn scan(&self, start: u64, n: usize) -> Result<usize, BoxError> {
        let mut st = self
            .conn
            .prepare_cached("SELECT v FROM pos WHERE k >= ?1 ORDER BY k LIMIT ?2")?;
        let mut rows = st.query(params![sk(start), n as i64])?;
        let mut bytes = 0;
        while let Some(r) = rows.next()? {
            bytes += r.get_ref(0)?.as_blob()?.len();
        }
        Ok(bytes)
    }

    fn reopen(&mut self) -> Result<(), BoxError> {
        self.conn = open_conn(&self.cfg)?;
        Ok(())
    }
}
