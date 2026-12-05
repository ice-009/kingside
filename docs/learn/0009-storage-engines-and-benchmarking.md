# 0009 · LSM trees vs B-trees, posting-list encodings and honest benchmarking

## The idea

Choosing a storage engine is choosing which cost you pay. Every engine moves work between three budgets, and you cannot shrink all three at once:

- **Write amplification**: bytes the engine writes to disk per byte you gave it.
- **Read amplification**: disk reads (or pages touched) per lookup.
- **Space amplification**: bytes on disk per byte of live data.

Issue #92 asked which engine fits the position index. The measured answer is in [the benchmark report](../benchmarks/0001-position-index-storage.md); this note is the vocabulary you need to read it.

### B-tree vs LSM tree

| | B-tree (redb, LMDB, SQLite) | LSM tree (RocksDB, fjall) |
| --- | --- | --- |
| Write path | Find the page, modify it in place (or copy-on-write it) | Append to a log and a sorted in-memory table; flush to immutable sorted files later |
| Read path | One root-to-leaf walk, about 3 to 4 pages for 10^8 keys | Check the memtable, then maybe several files (bloom filters skip most) |
| Write amplification | Whole page rewritten for a small change | Data is rewritten once per level during compaction (often 10 to 30x on a mixed workload) |
| Space amplification | Pages are partly empty (about 30% slack) | Old versions live until compaction (leveled: about 1.1 to 1.5x) |
| Sweet spot | Read-heavy, small updates | Write-heavy, bulk loads, cheap updates |

Analogy: a B-tree is a filing cabinet where every new paper is slotted into its exact folder immediately. An LSM tree is an inbox pile that you sort and merge into the cabinet in big batches.

**Why it matters here.** The position index is built in bulk (sorted input, written once) and then mostly read. Bulk-loaded sorted data is the best case for both families, so the differences show up in *updates* (appending a game to 80 posting lists) and in *how many files a read must touch*. A RocksDB **merge operator** turns "append game 1,000,001 to this list" into one tiny write; the lists are combined later in compaction.

### Posting lists: delta + varint vs roaring bitmaps

A posting list is the sorted list of game IDs that reached one position. Two common encodings:

- **Delta + varint**: store gaps, not IDs. `1000, 1003, 1010` becomes `1000, 3, 7`, and each gap costs one byte if it is under 128. Great when the list is sparse or small, and trivially appendable. Decoding is sequential.
- **Roaring bitmap**: split the ID space into 65,536-wide chunks; each chunk is stored as a sorted array (sparse), a 8 KiB bitmap (dense) or runs. Great for dense lists and for fast set intersection (AND of two lists), but it has fixed per-chunk overhead, so tiny lists cost more.
- **Elias-Fano**: a quasi-succinct encoding that gets within about 0.56 bits per element of the information-theoretic minimum for a sorted list, with random access. The report only computes its size; it is the thing to try if size becomes the bottleneck.

Rule of thumb from the data: the *distribution* of list lengths decides. Chess positions follow a power law: a handful of opening positions have hundreds of thousands of games, and millions of positions have exactly one. Most bytes (and most keys) live in the long tail of tiny lists, so per-key overhead matters more than the encoding of the huge lists.

### Benchmarking without fooling yourself

1. **Say what is cached.** A "warm" lookup hits the engine's block cache; a "cold" one pays the file read. The operating system's page cache sits underneath both: dropping it needs root (`sudo purge` on macOS, `echo 3 > /proc/sys/vm/drop_caches` on Linux). If you cannot drop it, say so, because a 1 GB index on a 16 GB machine is never really cold.
2. **Percentiles, not averages.** An average hides the tail. Users feel p99. Report p50, p95, p99 and the max, with the number of samples (a p99 over 20 samples is just the max).
3. **Separate classes of lookup.** A popular position (huge list) and a rare one (one game) stress different things: decode CPU versus index traversal.
4. **Verify while you measure.** Every timed lookup in the harness compares its answer to the expected list; a fast wrong engine is worthless.
5. **Same budget for everyone.** Same cache size, same encoding, same data, same machine, fixed random seed.
6. **Make it reproducible.** One command, pinned dependency versions, sample selection driven by a fixed seed, and the raw numbers committed next to the commands that produced them.
7. **Extrapolate honestly.** If you only measured 1M games, 10M is an estimate; say which numbers scale linearly and which do not (cache hit rate does not).

## How Kingside uses it

| Idea | Where |
| --- | --- |
| LSM vs B-tree, merge operators | [`services/position-index/bench/src/engines/`](../../services/position-index/bench/src/engines) |
| Posting-list encodings | [`encoding.rs`](../../services/position-index/bench/src/encoding.rs) and the `encodings` subcommand |
| Percentile latency, verified lookups | [`runner.rs`](../../services/position-index/bench/src/runner.rs) |
| Brute-force self-check | [`selfcheck.rs`](../../services/position-index/bench/src/selfcheck.rs) |
| Results and the decision | [benchmark report](../benchmarks/0001-position-index-storage.md) |

## Further reading

- Martin Kleppmann, *Designing Data-Intensive Applications*, chapter 3 (B-trees vs LSM trees).
- [RocksDB tuning guide: space, read and write amplification](https://github.com/facebook/rocksdb/wiki/RocksDB-Tuning-Guide).
- [Roaring bitmaps paper (Lemire et al.)](https://arxiv.org/abs/1603.06549) and [Partitioned Elias-Fano (Ottaviano, Venturini)](https://dl.acm.org/doi/10.1145/2600428.2609615).
- Gil Tene, [How NOT to measure latency](https://www.youtube.com/watch?v=lJ8ydIuPFeU) (coordinated omission).
