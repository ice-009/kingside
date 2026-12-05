//! The benchmark flow: build an index in an engine, then measure it.

use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Instant;

use crate::dataset::{self, Header};
use crate::encoding::{BoxError, Encoding, elias_fano_bytes};
use crate::engines::{self, Config, Engine, Record, dir_size};

/// Size and time of building one engine's index.
#[derive(Clone, Copy, Debug)]
pub struct BuildReport {
    /// Seconds for the initial sorted bulk load (includes encoding).
    pub load_s: f64,
    /// Seconds to flush and compact after the bulk load.
    pub settle_s: f64,
    /// On-disk bytes after the base build.
    pub base_bytes: u64,
    /// Games appended incrementally (0 if unsupported or disabled).
    pub appended_games: u32,
    /// `(position, game)` entries in the append batch.
    pub appended_entries: u64,
    /// Seconds to append the batch, including flush.
    pub append_s: f64,
    /// Seconds of compaction after the append.
    pub append_settle_s: f64,
    /// On-disk bytes after everything.
    pub final_bytes: u64,
}

fn encode_records(
    reader: impl Iterator<Item = (u64, Vec<u32>)>,
    enc: Encoding,
    keep: impl Fn(&[u32]) -> &[u32],
) -> impl Iterator<Item = Record> {
    reader.filter_map(move |(k, ids)| {
        let part = keep(&ids);
        if part.is_empty() {
            None
        } else {
            enc.encode(part).ok().map(|b| (k, b))
        }
    })
}

/// Loads `data` into `engine`: bulk-load all games below the cutoff, then append the rest.
///
/// # Errors
/// Propagates dataset and engine failures.
pub fn build(
    engine: &mut dyn Engine,
    cfg: &Config,
    data: &Path,
    append_games: u32,
) -> Result<BuildReport, BoxError> {
    let header = dataset::Reader::open(data)?.header;
    let appended_games = if engine.supports_append() {
        append_games.min(header.games)
    } else {
        0
    };
    let cutoff = header.games - appended_games;
    let enc = cfg.encoding;

    let t = Instant::now();
    let base = encode_records(dataset::Reader::open(data)?, enc, |ids| {
        &ids[..ids.partition_point(|&g| g < cutoff)]
    });
    engine.bulk_load(&mut { base })?;
    let load_s = t.elapsed().as_secs_f64();
    let t = Instant::now();
    engine.finish_load()?;
    let settle_s = t.elapsed().as_secs_f64();
    let base_bytes = dir_size(&cfg.dir)?;

    let (mut appended_entries, mut append_s, mut append_settle_s) = (0, 0.0, 0.0);
    if appended_games > 0 {
        // Materialise the batch first so only the engine's update path is timed.
        let tail: Vec<Record> = encode_records(dataset::Reader::open(data)?, enc, |ids| {
            &ids[ids.partition_point(|&g| g < cutoff)..]
        })
        .collect();
        let tail_entries = dataset::Reader::open(data)?
            .map(|(_, ids)| (ids.len() - ids.partition_point(|&g| g < cutoff)) as u64)
            .sum::<u64>();
        appended_entries = tail_entries;
        let t = Instant::now();
        engine.append(&mut tail.into_iter())?;
        append_s = t.elapsed().as_secs_f64();
        let t = Instant::now();
        engine.finish_load()?;
        append_settle_s = t.elapsed().as_secs_f64();
    }
    Ok(BuildReport {
        load_s,
        settle_s,
        base_bytes,
        appended_games,
        appended_entries,
        append_s,
        append_settle_s,
        final_bytes: dir_size(&cfg.dir)?,
    })
}

/// A sampled key with the expected answer.
#[derive(Clone, Copy, Debug)]
pub struct Sample {
    key: u64,
    len: u32,
    sum: u64,
}

/// Sampled keys per popularity class.
#[derive(Debug, Default)]
pub struct Samples {
    /// Lists with at most 3 games.
    pub rare: Vec<Sample>,
    /// Lists with 100 to 9,999 games.
    pub mid: Vec<Sample>,
    /// Lists with 10,000 to 99,999 games.
    pub popular: Vec<Sample>,
    /// Lists with 100,000 games or more.
    pub huge: Vec<Sample>,
    /// Distinct positions in the dataset.
    pub keys: u64,
}

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
}

fn reservoir(v: &mut Vec<Sample>, seen: &mut u64, cap: usize, s: Sample, rng: &mut Rng) {
    *seen += 1;
    if v.len() < cap {
        v.push(s);
    } else {
        let j = (rng.next() % *seen) as usize;
        if j < cap {
            v[j] = s;
        }
    }
}

/// One pass over the dataset picking sample keys per class (reservoir sampling, fixed seed).
///
/// # Errors
/// Dataset read errors.
pub fn collect_samples(data: &Path, rare_cap: usize, mid_cap: usize) -> Result<Samples, BoxError> {
    let mut s = Samples::default();
    let mut rng = Rng(0x9e37_79b9_7f4a_7c15);
    let (mut rare_seen, mut mid_seen) = (0, 0);
    for (key, ids) in dataset::Reader::open(data)? {
        s.keys += 1;
        let n = ids.len();
        let sample = Sample {
            key,
            len: n as u32,
            sum: ids.iter().map(|&i| u64::from(i)).sum(),
        };
        match n {
            0..=3 => reservoir(&mut s.rare, &mut rare_seen, rare_cap, sample, &mut rng),
            4..=99 => {}
            100..=9_999 => reservoir(&mut s.mid, &mut mid_seen, mid_cap, sample, &mut rng),
            10_000..=99_999 => s.popular.push(sample),
            _ => s.huge.push(sample),
        }
    }
    Ok(s)
}

/// Latency summary in microseconds.
#[derive(Clone, Copy, Debug, Default)]
pub struct Latency {
    /// Number of lookups measured.
    pub n: usize,
    /// Median.
    pub p50: f64,
    /// 95th percentile.
    pub p95: f64,
    /// 99th percentile.
    pub p99: f64,
    /// Slowest lookup.
    pub max: f64,
}

/// Nearest-rank percentile on an ascending slice.
#[must_use]
pub fn percentile(sorted: &[f64], p: f64) -> f64 {
    if sorted.is_empty() {
        return 0.0;
    }
    let rank = (p / 100.0 * sorted.len() as f64).ceil() as usize;
    sorted[rank.clamp(1, sorted.len()) - 1]
}

fn summarize(mut us: Vec<f64>) -> Latency {
    us.sort_by(f64::total_cmp);
    Latency {
        n: us.len(),
        p50: percentile(&us, 50.0),
        p95: percentile(&us, 95.0),
        p99: percentile(&us, 99.0),
        max: us.last().copied().unwrap_or(0.0),
    }
}

/// Fetches and decodes each sample `passes` times, verifying the answer against the dataset.
///
/// # Errors
/// Returns an error on a wrong answer or engine failure.
pub fn measure(
    engine: &dyn Engine,
    enc: Encoding,
    samples: &[Sample],
    passes: usize,
) -> Result<Latency, BoxError> {
    let mut us = Vec::with_capacity(samples.len() * passes);
    for _ in 0..passes {
        for s in samples {
            let t = Instant::now();
            let bytes = engine.get(s.key)?.ok_or("missing key")?;
            let ids = enc.decode(&bytes)?;
            let dt = t.elapsed();
            let sum: u64 = ids.iter().map(|&i| u64::from(i)).sum();
            if ids.len() != s.len as usize || sum != s.sum {
                return Err(format!("wrong posting list for {:016x}", s.key).into());
            }
            us.push(dt.as_secs_f64() * 1e6);
        }
    }
    Ok(summarize(us))
}

/// Resident set size of this process in MiB, via `ps` (no unsafe code needed).
#[must_use]
pub fn rss_mib() -> f64 {
    Command::new("ps")
        .args(["-o", "rss=", "-p", &std::process::id().to_string()])
        .output()
        .ok()
        .and_then(|o| String::from_utf8(o.stdout).ok())
        .and_then(|s| s.trim().parse::<f64>().ok())
        .map_or(0.0, |kib| kib / 1024.0)
}

/// Options for the `bench` subcommand.
#[derive(Clone, Debug)]
pub struct BenchOpts {
    /// Engine name.
    pub engine: String,
    /// Dataset from `prepare`.
    pub data: PathBuf,
    /// Database directory (wiped first).
    pub dir: PathBuf,
    /// Posting-list encoding.
    pub encoding: Encoding,
    /// Games held back and appended incrementally.
    pub append_games: u32,
    /// Cache budget in MiB.
    pub cache_mb: usize,
    /// Warm passes over each sample.
    pub passes: usize,
}

fn row(name: &str, class: &str, samples: usize, l: &Latency) {
    println!(
        "| {name} | {class} | {samples} | {:.1} | {:.1} | {:.1} | {:.1} | {:.0} |",
        l.p50,
        l.p95,
        l.p99,
        l.max,
        1e6 / l.p50.max(0.001)
    );
}

fn classes(s: &Samples) -> [(&'static str, &[Sample]); 4] {
    [
        ("rare (1-3 games)", &s.rare),
        ("mid (100-9,999)", &s.mid),
        ("popular (10k-99k)", &s.popular),
        ("huge (100k+)", &s.huge),
    ]
}

/// Runs the whole benchmark for one engine and prints markdown rows.
///
/// # Errors
/// Propagates dataset, engine and verification failures.
pub fn run(o: &BenchOpts) -> Result<(), BoxError> {
    if o.dir.exists() {
        std::fs::remove_dir_all(&o.dir)?;
    }
    let cfg = Config {
        dir: o.dir.clone(),
        encoding: o.encoding,
        cache_bytes: o.cache_mb << 20,
    };
    let header: Header = dataset::Reader::open(&o.data)?.header;
    eprintln!("sampling keys ...");
    let samples = collect_samples(&o.data, 20_000, 5_000)?;
    let mut engine = engines::open(&o.engine, &cfg)?;
    let name = engine.name();
    eprintln!("building {name} ...");
    let b = build(engine.as_mut(), &cfg, &o.data, o.append_games)?;
    let rss_build = rss_mib();
    let entries = header.entries as f64;

    println!(
        "### {name} ({:?} posting lists, {} MiB cache)\n",
        o.encoding, o.cache_mb
    );
    println!("| metric | value |\n| --- | --- |");
    println!(
        "| games | {} |\n| entries (position, game) | {} |\n| distinct positions | {} |",
        header.games, header.entries, samples.keys
    );
    let load_games = f64::from(header.games - b.appended_games);
    println!(
        "| bulk load | {:.1} s ({:.0} games/s) |",
        b.load_s,
        load_games / b.load_s
    );
    println!("| compact after load | {:.1} s |", b.settle_s);
    println!(
        "| build total | {:.1} s ({:.0} games/s) |",
        b.load_s + b.settle_s,
        load_games / (b.load_s + b.settle_s)
    );
    println!(
        "| size after build | {:.1} MiB |",
        b.base_bytes as f64 / 1_048_576.0
    );
    if b.appended_games > 0 {
        println!(
            "| append {} games ({} entries) | {:.2} s write + {:.2} s compact ({:.0} entries/s) |",
            b.appended_games,
            b.appended_entries,
            b.append_s,
            b.append_settle_s,
            b.appended_entries as f64 / b.append_s
        );
    } else {
        println!("| incremental append | unsupported by this engine |");
    }
    println!(
        "| final size | {:.1} MiB |",
        b.final_bytes as f64 / 1_048_576.0
    );
    println!(
        "| bytes per entry (disk / entries) | {:.2} |",
        b.final_bytes as f64 / entries
    );
    println!(
        "| bytes per game | {:.0} |",
        b.final_bytes as f64 / f64::from(header.games)
    );
    println!("| process RSS after build | {rss_build:.0} MiB |\n");

    println!(
        "| engine | class | keys | p50 us | p95 us | p99 us | max us | lookups/s at p50 |\n| --- | --- | --- | --- | --- | --- | --- | --- |"
    );
    // Cold-ish: a fresh handle, so the engine's own caches are empty. The OS page cache is NOT dropped.
    engine.reopen()?;
    for (class, set) in classes(&samples) {
        let set = &set[..set.len().min(2_000)];
        if !set.is_empty() {
            row(
                name,
                &format!("{class}, cold (reopened)"),
                set.len(),
                &measure(engine.as_ref(), o.encoding, set, 1)?,
            );
        }
    }
    for (class, set) in classes(&samples) {
        if !set.is_empty() {
            measure(engine.as_ref(), o.encoding, set, 1)?; // warm-up pass
            row(
                name,
                &format!("{class}, warm"),
                set.len(),
                &measure(engine.as_ref(), o.encoding, set, o.passes)?,
            );
        }
    }
    // Range scan: 20 scans of 10,000 consecutive keys.
    let t = Instant::now();
    let mut scanned = 0usize;
    for s in samples.rare.iter().take(20) {
        scanned += engine.scan(s.key, 10_000)?;
    }
    let dt = t.elapsed();
    println!(
        "\nrange scan: 20 x 10,000 keys in {dt:.2?} ({:.0} keys/s, {scanned} value bytes)",
        200_000.0 / dt.as_secs_f64()
    );
    println!("process RSS after lookups: {:.0} MiB\n", rss_mib());
    Ok(())
}

/// Posting-list size per encoding, split by list length.
///
/// # Errors
/// Dataset read or encode failures.
pub fn encodings(data: &Path) -> Result<(), BoxError> {
    const CLASSES: [(&str, usize, usize); 5] = [
        ("1", 1, 1),
        ("2-9", 2, 9),
        ("10-99", 10, 99),
        ("100-9,999", 100, 9_999),
        ("10,000+", 10_000, usize::MAX),
    ];
    #[derive(Default, Clone, Copy)]
    struct Acc {
        lists: u64,
        entries: u64,
        raw: u64,
        varint: u64,
        varint_zstd: u64,
        roaring: u64,
        ef: u64,
    }
    let reader = dataset::Reader::open(data)?;
    let games = reader.header.games;
    let mut acc = [Acc::default(); 5];
    for (_, ids) in reader {
        let n = ids.len();
        let ci = CLASSES
            .iter()
            .position(|c| n >= c.1 && n <= c.2)
            .unwrap_or(0);
        let v = Encoding::Varint.encode(&ids)?;
        let a = &mut acc[ci];
        a.lists += 1;
        a.entries += n as u64;
        a.raw += 4 * n as u64;
        a.varint += v.len() as u64;
        // Per-value zstd only pays off on long lists; short ones are stored raw.
        a.varint_zstd += if v.len() >= 64 {
            zstd::bulk::compress(&v, 3)?.len().min(v.len()) as u64
        } else {
            v.len() as u64
        };
        a.roaring += Encoding::Roaring.encode(&ids)?.len() as u64;
        a.ef += elias_fano_bytes(n, u64::from(games)) as u64;
    }
    println!(
        "| list length | lists | entries | raw u32 B/entry | delta+varint | varint+zstd(3) | roaring | elias-fano (formula) |"
    );
    println!("| --- | --- | --- | --- | --- | --- | --- | --- |");
    let mut tot = Acc::default();
    let line = |label: &str, a: &Acc| {
        let e = a.entries.max(1) as f64;
        println!(
            "| {label} | {} | {} | {:.2} | {:.3} | {:.3} | {:.3} | {:.3} |",
            a.lists,
            a.entries,
            a.raw as f64 / e,
            a.varint as f64 / e,
            a.varint_zstd as f64 / e,
            a.roaring as f64 / e,
            a.ef as f64 / e
        );
    };
    for (c, a) in CLASSES.iter().zip(&acc) {
        line(c.0, a);
        tot.lists += a.lists;
        tot.entries += a.entries;
        tot.raw += a.raw;
        tot.varint += a.varint;
        tot.varint_zstd += a.varint_zstd;
        tot.roaring += a.roaring;
        tot.ef += a.ef;
    }
    line("**all**", &tot);
    println!(
        "\nTotals (value bytes only, no keys): raw {} MiB, varint {} MiB, varint+zstd {} MiB, roaring {} MiB, elias-fano {} MiB",
        tot.raw >> 20,
        tot.varint >> 20,
        tot.varint_zstd >> 20,
        tot.roaring >> 20,
        tot.ef >> 20
    );
    Ok(())
}
