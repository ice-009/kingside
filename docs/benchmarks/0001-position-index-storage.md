# Benchmark 0001 · Position-index storage engines on 1M games

Spike for [#92](https://github.com/ice-009/kingside/issues/92). The decision is recorded in [ADR 0008](../adr/0008-position-index-storage-engine.md); the background ideas are in [learning note 0009](../learn/0009-storage-engines-and-benchmarking.md). Everything below was produced by the harness in [`services/position-index/bench`](../../services/position-index/bench) on one machine, one run per cell (no repeats), on 2026-11-29.

## Summary

- **Latency does not pick the engine.** Every engine answers a warm point lookup in 1 to 3 microseconds for a rare position, and with delta+varint the worst warm p99 for a list of up to 100,000 games is about 50 microseconds. The target was 5 milliseconds, so there are about 100x of headroom everywhere.
- **Size, update cost and build time do separate them.** RocksDB is the smallest (945 MiB for 1M games), and the only engine where appending games is nearly free at write time (0.17 s for 10,000 games, 4.8M entries/s, via a merge operator).
- **The ADR 0007 sizing assumed the wrong shape of data.** It assumed 35% of position occurrences are distinct positions. In 1M strong-player games it is **79%** (65.1M distinct positions for 82.5M occurrences), and 97.6% of all posting lists have exactly one game. The index is dominated by 8-byte keys of positions seen once, not by posting lists.
- **Delta+varint beats Roaring** for this data in every list-length bucket: 2.76 vs 14.98 bytes per entry overall, and about 6x faster to fetch for the biggest lists. Elias-Fano (size computed, not implemented) would save about 1.8% over varint.
- **Recommendation: RocksDB with delta+varint posting lists**, plus a follow-up decision (not made here) to stop indexing positions deep in games, because that is what makes the size target reachable (see [Findings](#findings-that-change-the-design)).

## Targets from the issue

| Target | Result | Verdict |
| --- | --- | --- |
| At most 6 bytes per position entry on disk | 12.0 B/entry (RocksDB, all plies); 2.76 B/entry for posting-list values alone; **4.6 B/entry with plies 0-20 only** | Not met for all plies. Met for values, and met with a ply limit |
| p99 posting-list fetch under 5 ms warm for lists up to 100k games | popular (10k-99k), delta+varint: 37 to 50 microseconds warm p99 on every engine; huge (100k+, 6 lists): at most 0.42 ms warm max | Met, by 100x |
| Full 1M build under 10 minutes | RocksDB 15.7 s load+compact, plus 8.4 s once to replay PGN and compute 82M Zobrist hashes. Slowest engine (redb) 33.5 s | Met, by 20x |
| Harness self-check against brute force on 1k games | `cargo test` and the `selfcheck` command check every position of 1,000 generated games (42,633 distinct) on all engines and both encodings, including the append path | Met |

## Machine and software

| | |
| --- | --- |
| Machine | MacBook, Apple M4 (4 performance + 6 efficiency cores), 16 GiB RAM, internal NVMe SSD (Apple Fabric), 24 GiB free during the runs |
| OS | macOS 27.2.1 |
| Rust | 1.100.1, `--release` with the workspace profile (fat LTO, `codegen-units = 1`) |
| Engines | `rocksdb` 0.25.0 (RocksDB 11.8.1, `lz4` for upper levels, `zstd` for the bottom level, 10-bit bloom filter, 128 MiB write buffer), `redb` 4.5.0, `fjall` 3.1.13 (default lz4), `rusqlite` 0.42.0 (bundled SQLite, journal off, `synchronous=OFF`), plus a purpose-built "sortedfile" baseline |
| Replay and hashing | `pgn-reader` 0.29.1, `shakmaty` 0.30.2 (`Zobrist64`, en passant `Legal`) |
| Cache budget | 1,024 MiB per engine (`--cache-mb`); sortedfile uses none and relies on the OS page cache |
| Not measured | LMDB/heed (a B-tree like redb), Postgres, and an implemented Elias-Fano codec; see [Limitations](#limitations) |

## Data

- **Source**: [Lichess Elite Database](https://database.nikonoel.fr/) (games from the Lichess CC0 dump where both players are strong), months 2021-05 and 2021-06, concatenated in file order, **first 1,000,000 games**. It was used instead of a standard monthly dump because `database.lichess.org` throttled this connection to about 10 KB/s per stream (one 260 MB month would have taken hours), while the elite mirror served 6 MB/s. Strong-player games are also a closer stand-in for over-the-board games than the full online population.
- **Indexed positions**: every ply, including the start position (so `plies + 1` positions per game), deduplicated per game so a position reached twice in one game counts once.
- **Game ID** = 0-based order in the file (`u32`). **Key** = the 64-bit Zobrist hash, big-endian (8 bytes).
- **Appended games**: the last 10,000 games (817,296 entries) are held back and appended after the base build, to measure the incremental path.

| Dataset | Value |
| --- | --- |
| Games | 1,000,000 (0 skipped) |
| Plies | 81,914,784 (81.9 per game) |
| Entries after per-game dedup | 82,457,528 |
| Distinct positions (keys) | 65,142,212 (79.0% of entries) |
| Lists with exactly 1 game | 63,588,510 (97.6% of keys) |
| Lists with 10,000+ games | 109 keys, 4.68M entries |
| Dataset file | 1,060 MiB, built in 8.4 s (166,000 games/s replay) |

## Commands

```sh
mkdir -p ~/Developer/kingside-data/elite && cd ~/Developer/kingside-data/elite
curl -O https://database.nikonoel.fr/lichess_elite_2021-05.zip
curl -O https://database.nikonoel.fr/lichess_elite_2021-06.zip
cd ~/Developer/kingside-data
export DYLD_FALLBACK_LIBRARY_PATH=/Library/Developer/CommandLineTools/usr/lib   # macOS, for RocksDB's bindgen
B="cargo run --release -p kingside-position-index-bench --features rocksdb --"
(unzip -p elite/lichess_elite_2021-05.zip; unzip -p elite/lichess_elite_2021-06.zip) \
  | $B prepare --pgn - --games 1000000 --out elite-1m.dat
$B encodings --data elite-1m.dat
for run in "sortedfile varint" "fjall varint" "sqlite varint" "redb varint" "rocksdb varint" "rocksdb roaring"; do
  set -- $run
  /usr/bin/time -l $B bench --engine $1 --encoding $2 --data elite-1m.dat --db db-$1-$2
done
# ply-limit experiment
... | $B prepare --pgn - --games 1000000 --max-ply 20 --out ply20.dat   # and 40
```

Each engine ran alone, one process per engine, defaults for everything else (10,000 appended games, 1,024 MiB cache, 3 warm passes).

## Results

### Build, size and memory

| Engine | Bulk load | Compact | Build total (games/s) | Size after build | Append 10k games (write / settle) | Final size | Bytes per entry | Peak RSS |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| rocksdb, varint | 7.5 s | 8.2 s | **15.7 s** (63,000) | **933 MiB** | **0.17 s** / 14.1 s | **945 MiB** | **12.0** | 873 MiB |
| rocksdb, roaring | 9.0 s | 13.5 s | 22.5 s (44,000) | 1,095 MiB | 0.17 s / 17.4 s | 1,100 MiB | 14.0 | 832 MiB |
| redb, varint | 32.5 s | 1.0 s | 33.5 s (30,000) | 976 MiB | 11.8 s / 8.6 s | 1,847 MiB | 23.5 | 1,475 MiB |
| fjall, varint | 4.9 s | 7.3 s | 12.2 s (81,000) | 1,867 MiB | 1.4 s / 7.4 s | 1,861 MiB | 23.7 | 841 MiB |
| sqlite, varint | 15.0 s | none | 15.0 s (66,000) | 1,164 MiB | 3.2 s / none | 1,292 MiB | 16.4 | 1,351 MiB |
| sortedfile, varint | 2.6 s | none | **2.6 s** (383,000) | 976 MiB | unsupported | 976 MiB | 12.4 | 56 MiB |

Notes on reading the table:

- "Bytes per entry" is final disk usage (allocated 512-byte blocks) divided by 82.5M `(position, game)` entries, so it includes keys and all overhead. A singleton position costs 8 (key) + 1 to 4 (length and value) bytes in the cheapest layout, which is why 12 bytes per entry is already close to the floor for this data.
- Bulk load feeds keys in sorted order, which is the best case for every engine (and the reason the flat file is fastest). Real incremental ingest of random-order keys will be slower and is not what this table measures.
- **Append settle** is a full-database compaction after the append, which is the worst case. RocksDB's write is cheap because a merge operand is just queued; the cost moves to compaction or to the first read of each touched key. A production service would let background compaction do that work; this run did not measure read latency on the uncompacted merge state.
- redb's file grew from 976 to 1,847 MiB after appending 817k entries in 10,000-key transactions, and compaction did not give the space back. This may be tuned away with larger transactions; it was not investigated. fjall's 1.9 GiB base size (2x RocksDB with the same lz4) was not tuned either.
- The RSS column is the OS-reported peak of the whole process, including the 1 GiB cache budget, the 82M-pair dataset reader buffers and the sample sets; the flat-file run's 56 MiB shows the harness's own floor.

### Point lookups (microseconds, includes fetching and decoding the list)

"Cold" means the database was closed and reopened, so the engine's own block cache is empty. The OS page cache was **not** dropped (it needs root; see [Limitations](#limitations)), so "cold" here is cold for the engine only, and every file read is served from RAM. Classes are by posting-list length. Each warm figure is 3 passes after a warm-up pass; each cold figure is a single pass over up to 2,000 keys. A p99 over 6 samples (huge) or 103 samples (popular) is effectively the max; read the `n` column.

| Engine | Class | n | Warm p50 | Warm p95 | Warm p99 | Cold p50 | Cold p95 | Cold p99 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| rocksdb varint | rare (1-3 games) | 20,000 | 1.2 | 1.5 | 2.0 | 7.5 | 8.9 | 15.6 |
| rocksdb varint | mid (100-9,999) | 5,000 | 1.5 | 3.8 | 11.1 | 7.6 | 10.3 | 19.0 |
| rocksdb varint | popular (10k-99k) | 103 | 19.2 | 31.9 | 39.2 | 36.8 | 61.1 | 82.8 |
| rocksdb varint | huge (100k+) | 6 | 75.8 | 410 | 410 | 270 | 557 | 557 |
| rocksdb roaring | rare | 20,000 | 1.5 | 1.9 | 2.3 | 6.8 | 8.1 | 13.8 |
| rocksdb roaring | mid | 5,000 | 2.3 | 5.8 | 11.8 | 8.0 | 10.1 | 15.3 |
| rocksdb roaring | popular | 103 | 41.3 | 148 | 278 | 45.4 | 168 | 389 |
| rocksdb roaring | huge | 6 | 477 | 2,545 | 2,545 | 614 | 2,648 | 2,648 |
| redb | rare | 20,000 | 0.8 | 1.0 | 1.2 | 2.2 | 3.2 | 3.6 |
| redb | mid | 5,000 | 1.0 | 3.2 | 11.0 | 2.6 | 4.8 | 11.7 |
| redb | popular | 103 | 18.7 | 26.3 | 39.0 | 22.2 | 38.5 | 53.5 |
| redb | huge | 6 | 73.6 | 402 | 402 | 107 | 750 | 750 |
| fjall | rare | 20,000 | 1.7 | 2.0 | 2.2 | 4.8 | 6.3 | 8.8 |
| fjall | mid | 5,000 | 1.5 | 3.5 | 10.2 | 4.5 | 6.7 | 11.8 |
| fjall | popular | 103 | 17.9 | 27.5 | 37.2 | 24.0 | 33.0 | 50.6 |
| fjall | huge | 6 | 65.5 | 373 | 373 | 119 | 1,330 | 1,330 |
| sqlite | rare | 20,000 | 3.1 | 3.4 | 3.5 | 4.5 | 5.3 | 6.8 |
| sqlite | mid | 5,000 | 3.4 | 5.6 | 13.5 | 4.4 | 6.9 | 13.2 |
| sqlite | popular | 103 | 22.5 | 38.1 | 49.5 | 24.2 | 38.2 | 55.1 |
| sqlite | huge | 6 | 96.1 | 498 | 498 | 100 | 759 | 759 |
| sortedfile | rare | 20,000 | 0.9 | 1.2 | 1.3 | 1.3 | 14.3 | 23.3 |
| sortedfile | mid | 5,000 | 1.0 | 3.2 | 10.3 | 1.5 | 19.9 | 29.5 |
| sortedfile | popular | 103 | 17.9 | 27.5 | 39.7 | 31.2 | 50.0 | 61.1 |
| sortedfile | huge | 6 | 75.1 | 418 | 418 | 76 | 428 | 428 |

What the numbers say:

- For rare and mid lists the cost is the engine's path to the key (about 1 to 3 microseconds warm). For popular and huge lists it is **decode time**: the 1M-game start-position list is about 1 MB of varints and takes about 0.4 ms to fetch and decode on every engine, so the engines converge.
- The cold-cache RocksDB gap (7.5 vs 2.2 to 4.8 microseconds for rare keys) is the cost of its index and filter block lookups after a reopen; it vanishes warm. Both are 3 to 4 orders of magnitude under the 5 ms budget.
- Roaring is 2 to 8x slower to fetch and decode large lists and much bigger for small ones (next section).
- redb and the flat file are the fastest readers; the flat file is a lower bound (one `pread` of about 2 KB plus a scan).

### Range scan (20 scans of 10,000 consecutive keys, warm)

| Engine | Keys/s |
| --- | --- |
| sortedfile | 218M |
| redb | 57M |
| sqlite | 27M |
| fjall | 14M |
| rocksdb | 9M |

Range scans are not on the position-index query path (lookups are by hash, and hash order has no meaning). They would matter for compaction, backup and export, where all engines are fast enough.

### Posting-list encodings (value bytes only, no keys)

Bytes per `(position, game)` entry, by posting-list length. Raw is a plain `u32` per game. "Varint + zstd" compresses each list of at least 64 bytes with zstd level 3. Elias-Fano is the textbook size formula `n * (2 + ceil(log2(universe / n)))` bits, not an implemented codec.

| List length | Lists | Entries | Raw | Delta + varint | Varint + zstd | Roaring | Elias-Fano (formula) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 63,588,510 | 63,588,510 | 4.00 | 2.98 | 2.98 | 18.00 | 3.00 |
| 2-9 | 1,386,876 | 4,206,971 | 4.00 | 2.91 | 2.91 | 11.75 | 2.72 |
| 10-99 | 152,162 | 3,666,646 | 4.00 | 2.56 | 2.56 | 5.89 | 2.21 |
| 100-9,999 | 14,555 | 6,316,450 | 4.00 | 1.83 | 1.72 | 2.31 | 1.58 |
| 10,000+ | 109 | 4,678,951 | 4.00 | 1.04 | 0.56 | 1.14 | 0.70 |
| **All** | 65,142,212 | 82,457,528 | 4.00 | **2.76** | 2.73 | 14.98 | 2.71 |

Total value bytes: raw 314 MiB, delta+varint 217 MiB, varint+zstd 214 MiB, Roaring 1,178 MiB, Elias-Fano 213 MiB.

- Roaring has a fixed header cost per bitmap (cookie, container descriptors), 18 bytes for a one-element list. With 98% singleton lists that is fatal, and it still loses at 100 to 9,999 games because sparse chunks fall back to arrays of `u16` plus headers. It only ties varint above 10,000 games, and even there it is slower to decode.
- Zstd on top of varint saves 1% overall (46% on the 109 giant lists, nothing elsewhere); not worth CPU for now.
- Elias-Fano is within 2% of varint overall; its advantage is random access and skipping, which matters for list intersection, not for a single fetch.
- Roaring's real strength, fast AND/OR of two large lists, is not measured here because the current feature set only fetches one list. Converting a varint list to a bitmap in memory when intersecting is cheap and keeps disk small.

### Findings that change the design

**1. Most of the index is positions seen once.** 63.6M of 65.1M keys have one game. Their list costs 3 bytes; their key costs 8. The ply limit decides how much of this the index carries (RocksDB, delta+varint, 1M games, same harness):

| Indexed plies | Entries | Distinct positions | Singleton keys | Final size | Bytes per entry | Build (load + compact) |
| --- | --- | --- | --- | --- | --- | --- |
| 0-20 | 20.9M | 4.9M | n/a | 92 MiB | **4.6** | 1.0 s |
| 0-40 | 40.1M | 23.1M | n/a | 371 MiB | 9.7 | 6.5 s |
| all (average 82) | 82.5M | 65.1M | 63.6M | 945 MiB | 12.0 | 15.7 s |

(The ply-limited runs used `--passes 1` and defaults otherwise; only entries, size and build time are quoted, and singleton counts were not recorded for them.) Positions after about ply 20 in 2400+ games are rarely shared. The opening tree (the main use of the index) needs the shared part; exact-position search for a deep position can fall back to a rarer path, for example indexing it only if at least two games contain it, or verifying candidates found through the material-signature index (#144). This is a product decision, so it is flagged for #96 rather than made here.

**2. The ADR 0007 sizing has to be re-derived.** It assumed 35% distinct positions, 34 bytes per key and 3 bytes per posting. Measured at 1M strong-player games: 79% distinct, about 12 bytes per entry all-in, 2.76 bytes per posting. Scaling to 10M games is not linear, because more games means more repeated openings: the distinct fraction will fall, but no part of this report measures by how much. A bound: at the measured 12.0 bytes per entry, 800M entries would be 9.6 GB before write amplification, well inside the 25 GB the ADR budgets, so the hardware plan is not in danger. What changes is the expected shape (many singleton keys), not the box.

**3. Hash order has no locality.** Keys are random 64-bit hashes, so every lookup of a query touches an unrelated part of the tree or file. That is fine on NVMe and with the hot top of the tree in cache, and it is why caches matter more than engines. It also means the opening tree (many next-move lookups per query) pays the random-read cost per child.

## Limitations

- **The OS page cache was not dropped.** `sudo purge` needs a password on this machine, and the whole database (about 1 GiB) fits easily in 16 GiB of RAM, so no engine read from disk in any run. "Cold" numbers are engine-cache-cold only. True NVMe-cold numbers (about 100 microseconds per random read) need a Linux box with `echo 3 > /proc/sys/vm/drop_caches` between the build and the lookup phase, and a database larger than RAM. This is the biggest gap and should be repeated on the target hardware from ADR 0007 before anyone quotes a cold figure.
- **One run per cell.** There are no repeats and no confidence intervals. Microsecond-level differences (for example redb 0.8 vs RocksDB 1.2 microseconds warm) are within what a repeat could move; millisecond-level and 2x size differences are not.
- **1M games, not 10M.** Nothing was extrapolated except where stated. Distinct-position ratio, tree depth and compaction cost all change with scale.
- **Elite online games stand in for over-the-board games.** Real OTB collections (ChessBase-style) have more repeated opening lines and longer prepared theory, so they would have fewer singletons than this sample.
- **Engines were configured sensibly, not tuned.** fjall and redb sizes after append suggest tuning headroom; RocksDB had bloom filters and zstd on the bottom level, which SQLite and redb do not have.
- **Not measured**: LMDB/heed, Postgres as a baseline (SQLite stands in for a relational B-tree), an implemented Elias-Fano codec, concurrent readers under write load, durability costs (WAL and fsync were off for RocksDB and SQLite builds), crash recovery, and read latency on the uncompacted RocksDB merge state.
- The Zobrist keys come from `shakmaty`'s tables, which the Rust tests confirm match Polyglot for the start position (`0x463b96181691fc9c`). Hash collisions (about 65M keys: roughly a 0.01% chance of any collision) are not handled or measured.

## Reproducing

See "Running the position-index storage benchmark" in the repository [README](../../README.md#running-the-position-index-storage-benchmark). Raw outputs of this run were captured with `/usr/bin/time -l` under `~/Developer/kingside-data/results/` (outside the repo, not committed).
