//! CLI for the position-index storage benchmark. See the crate README section in the repo
//! `README.md` and `docs/benchmarks/0001-position-index-storage.md`.

use std::fs::File;
use std::io::BufReader;
use std::path::PathBuf;
use std::time::Instant;

use kingside_position_index_bench::encoding::{BoxError, Encoding};
use kingside_position_index_bench::runner::{self, BenchOpts};
use kingside_position_index_bench::{dataset, engines, pgn, selfcheck};

const USAGE: &str = "usage:
  kingside-position-index-bench prepare --pgn <file.pgn[.zst]|-> --games <N> --out <dataset> [--max-ply <P>]
  kingside-position-index-bench bench --engine <rocksdb|redb|fjall|sqlite|sortedfile> --data <dataset> --db <dir>
        [--encoding varint|roaring] [--append-games <N>] [--cache-mb <M>] [--passes <K>]
  kingside-position-index-bench encodings --data <dataset>
  kingside-position-index-bench selfcheck [--engine <name>|all] [--games <N>]";

struct Args(Vec<String>);

impl Args {
    fn get(&self, flag: &str) -> Option<&str> {
        self.0
            .iter()
            .position(|a| a == flag)
            .and_then(|i| self.0.get(i + 1))
            .map(String::as_str)
    }

    fn need(&self, flag: &str) -> Result<&str, BoxError> {
        self.get(flag)
            .ok_or_else(|| format!("missing {flag}\n{USAGE}").into())
    }

    fn num<T: std::str::FromStr>(&self, flag: &str, default: T) -> Result<T, BoxError> {
        self.get(flag).map_or(Ok(default), |v| {
            v.parse()
                .map_err(|_| format!("bad value for {flag}").into())
        })
    }
}

fn prepare(a: &Args) -> Result<(), BoxError> {
    let path = PathBuf::from(a.need("--pgn")?);
    let games: u32 = a.num("--games", 1_000_000)?;
    let max_ply: usize = a.num("--max-ply", usize::MAX)?;
    let out = PathBuf::from(a.need("--out")?);
    // `--pgn -` reads stdin, e.g. `unzip -p lichess_elite_2021-06.zip | ... --pgn -`.
    let raw: Box<dyn std::io::Read> = if path.as_os_str() == "-" {
        Box::new(std::io::stdin().lock())
    } else {
        Box::new(File::open(&path)?)
    };
    let file = BufReader::with_capacity(1 << 20, raw);
    let input: Box<dyn std::io::Read> = if path.extension().is_some_and(|e| e == "zst") {
        Box::new(zstd::Decoder::new(file)?)
    } else {
        Box::new(file)
    };
    let started = Instant::now();
    let mut pairs: Vec<(u64, u32)> = Vec::new();
    let stats = pgn::replay(input, games, max_ply, |id, hashes| {
        pairs.extend(hashes.iter().map(|&h| (h, id)));
        if id % 100_000 == 0 && id > 0 {
            eprintln!(
                "{id} games, {:.0} games/s",
                f64::from(id) / started.elapsed().as_secs_f64()
            );
        }
    })?;
    let replay_s = started.elapsed().as_secs_f64();
    let raw = pairs.len();
    let h = dataset::write(&out, pairs, stats.games, stats.plies)?;
    println!(
        "games={} skipped={} plies={} raw_pairs={raw} entries_after_dedup={} replay={replay_s:.1}s ({:.0} games/s) total={:.1}s",
        stats.games,
        stats.skipped,
        stats.plies,
        h.entries,
        f64::from(stats.games) / replay_s,
        started.elapsed().as_secs_f64()
    );
    Ok(())
}

fn main() -> Result<(), BoxError> {
    let mut argv: Vec<String> = std::env::args().skip(1).collect();
    if argv.is_empty() {
        return Err(USAGE.into());
    }
    let cmd = argv.remove(0);
    let a = Args(argv);
    match cmd.as_str() {
        "prepare" => prepare(&a),
        "bench" => runner::run(&BenchOpts {
            engine: a.need("--engine")?.to_owned(),
            data: PathBuf::from(a.need("--data")?),
            dir: PathBuf::from(a.need("--db")?),
            encoding: Encoding::parse(a.get("--encoding").unwrap_or("varint"))?,
            append_games: a.num("--append-games", 10_000)?,
            cache_mb: a.num("--cache-mb", 1024)?,
            passes: a.num("--passes", 3)?,
        }),
        "encodings" => runner::encodings(&PathBuf::from(a.need("--data")?)),
        "selfcheck" => {
            let games = selfcheck::random_games(a.num("--games", 1000)?, 42);
            let which = a.get("--engine").unwrap_or("all");
            let names: Vec<&str> = if which == "all" {
                engines::ALL.to_vec()
            } else {
                vec![which]
            };
            for name in names {
                for enc in [Encoding::Varint, Encoding::Roaring] {
                    let dir = std::env::temp_dir()
                        .join(format!("kingside-selfcheck-{name}-{}", std::process::id()));
                    let res = selfcheck::run(name, &dir, &games, enc);
                    let _ = std::fs::remove_dir_all(&dir);
                    match res {
                        Ok(n) => println!("{name} {enc:?}: ok ({n} positions match brute force)"),
                        Err(e)
                            if name == "rocksdb"
                                && e.to_string().contains("--features rocksdb") =>
                        {
                            println!("{name}: skipped ({e})");
                            break;
                        }
                        Err(e) => return Err(format!("{name} {enc:?}: {e}").into()),
                    }
                }
            }
            Ok(())
        }
        _ => Err(USAGE.into()),
    }
}
