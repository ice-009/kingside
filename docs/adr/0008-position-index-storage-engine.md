# 0008. Position index storage: RocksDB with delta+varint posting lists

- Status: Accepted
- Date: 2026-11-29

## Context

The position index maps a 64-bit Zobrist hash to the sorted list of game IDs that reached that position ([README: Position index](../../README.md#position-index)). Issue #92 asked us to measure RocksDB against alternatives before committing, using these targets: at most 6 bytes per position entry on disk, p99 posting-list fetch under 5 ms warm for lists up to 100k games, and a full 1M-game build under 10 minutes.

[Benchmark 0001](../benchmarks/0001-position-index-storage.md) indexed every ply of 1,000,000 strong-player Lichess games (82.5M entries, 65.1M distinct positions) in RocksDB, redb, fjall, SQLite and a flat sorted file, with delta+varint and Roaring posting lists. The facts that decide this:

- Warm point lookups take 1 to 3 microseconds (rare positions) and at most about 50 microseconds p99 for lists up to 100k games on every engine. Lookup latency is not a differentiator at this scale.
- RocksDB is the smallest general-purpose engine: 945 MiB (12.0 bytes per entry), against 1,292 MiB for SQLite and about 1,850 MiB for redb and fjall after appends.
- RocksDB is the only engine where appending games is cheap at write time: 10,000 games (817k entries) in 0.17 s through a merge operator, against 1.4 s (fjall), 3.2 s (SQLite) and 11.8 s (redb) for read-modify-write.
- Build time is not a constraint: 16 s for 1M games on a laptop.
- Delta+varint is 2.76 bytes per entry for posting values; Roaring is 14.98, because 97.6% of the lists hold one game and a Roaring bitmap has a fixed header. Roaring is also about 6x slower to fetch the largest lists.
- The 6-bytes-per-entry target is not met when every ply is indexed (12.0), because 79% of occurrences are positions seen once and each costs an 8-byte key. It is met (4.6) if only plies 0 to 20 are indexed.

## Decision

1. The position index stores one RocksDB column family keyed by the 8-byte big-endian Zobrist hash, with the posting list as the value, **encoded as delta+varint** (first game ID, then gaps as LEB128 varints).
2. New games are added with a RocksDB **merge operator** that unions the operand into the existing list (the benchmark's implementation in `services/position-index/bench/src/engines/rocks.rs` is the starting point), so ingest does not read-modify-write.
3. Compression: LZ4 on upper levels, Zstd on the bottom level, 10-bit bloom filters, as benchmarked.
4. Roaring bitmaps are not a storage format. If list intersection needs bitmaps, decode into a Roaring bitmap in memory at query time.
5. The key layout and the policy for which positions to index (all plies, a ply limit, or only positions seen at least twice) is left to #96. The benchmark's recommendation to that issue: do not carry singleton positions deeper than about ply 20 to 30 unless a product requirement needs exact search there, because they are most of the index.
6. The ADR 0007 capacity numbers for the position index (35% distinct positions, 34 bytes per key) should be revised in a follow-up using the measured figures.

## Consequences

- We take on the C++ build of RocksDB: a slow first build (several minutes) and `libclang` for `bindgen`. CI therefore builds the benchmark crate without RocksDB (feature `rocksdb`, off by default), and the service crate will need a cached build or a prebuilt image.
- Reads on keys with queued merge operands pay the merge at read time until compaction folds them. This was not measured; #96 should measure read latency on uncompacted merge state and set compaction accordingly.
- Cold (NVMe, not page cache) latency was not measured because the machine could not drop its page cache. Re-run on the target server hardware (ADR 0007) before quoting cold numbers. If NVMe-cold latency is a problem, the pure-Rust alternatives (redb for reads, fjall for writes) are viable: they were within a few microseconds of RocksDB warm, and the engine sits behind a small trait in the benchmark, so switching is a contained change.
- Pure-Rust engines were not rejected for performance. They were not chosen because they were larger (redb, fjall) or slower to update (redb), and because RocksDB with merge operators is the proven design used by lila-openingexplorer.
- Delta+varint makes lists cheap to append and decode but not randomly accessible; skipping within a list (for intersections of huge lists) needs a skip table or decode-to-bitmap. Elias-Fano would save under 2% and is not worth the complexity now.
