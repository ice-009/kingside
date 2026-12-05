//! `vectors <dir> <zobrist.json>`: check the shared test vectors with shakmaty.
//! `bench <pgn> <games>`: native timings for the ADR's table.

use std::fmt::Write as _;
use std::fs;
use std::time::Instant;

use chess_core_parity_spike::{
    canonical_moves, legal_hash, parse_fen, parse_fen_unchecked, perft, polyglot_hash, replay,
};
use serde_json::Value;
use shakmaty::{CastlingMode, Chess, Position};

type Res<T> = Result<T, Box<dyn std::error::Error>>;

fn rows(path: &str) -> Res<Vec<Value>> {
    let text = fs::read_to_string(path)?;
    Ok(text
        .lines()
        .filter(|l| !l.is_empty())
        .map(serde_json::from_str)
        .collect::<Result<_, _>>()?)
}

fn s<'a>(v: &'a Value, k: &str) -> &'a str {
    v[k].as_str().unwrap_or_default()
}

fn hex(h: u64) -> String {
    format!("{h:016x}")
}

fn fen_pos(fen: &str) -> Res<Chess> {
    parse_fen_unchecked(fen).ok_or_else(|| format!("shakmaty cannot represent FEN {fen}").into())
}

/// One checker per category; each returns (checked, failures as text).
fn check(dir: &str, zobrist_json: &str) -> Res<bool> {
    let mut report = String::new();
    let mut ok = true;
    let mut tally = |name: &str, n: usize, fails: Vec<String>| {
        let _ = writeln!(
            report,
            "{name:<12} {n:>5} checked, {} mismatches",
            fails.len()
        );
        for f in fails.iter().take(5) {
            let _ = writeln!(report, "    {f}");
        }
        ok &= fails.is_empty();
    };

    let perft_rows = rows(&format!("{dir}/perft.ndjson"))?;
    let mut fails = vec![];
    for r in &perft_rows {
        let p = fen_pos(s(r, "fen"))?;
        let depth = r["ci_depth"].as_u64().unwrap_or(1);
        for d in 1..=depth {
            let want = r["nodes"][usize::try_from(d - 1)?].as_u64().unwrap_or(0);
            let got = perft(&p, u32::try_from(d)?);
            if got != want {
                fails.push(format!("{} d{d}: {got} != {want}", s(r, "name")));
            }
        }
    }
    tally("perft", perft_rows.len(), fails);

    let fen_rows = rows(&format!("{dir}/fen.ndjson"))?;
    let mut fails = vec![];
    let mut unrepresentable = 0;
    for r in &fen_rows {
        // chess-core's isValid() and shakmaty's strict constructor must agree on legality.
        let strict = parse_fen(s(r, "input")).is_some();
        if strict != r["valid"].as_bool().unwrap_or(false) {
            fails.push(format!(
                "valid: shakmaty {strict}, chess-core {}: {}",
                r["valid"],
                s(r, "input")
            ));
        }
        let Some(a) = parse_fen_unchecked(s(r, "input")) else {
            unrepresentable += 1;
            continue;
        };
        for k in ["xfen", "shredder"] {
            let b = fen_pos(s(r, k))?;
            if legal_hash(&a) != legal_hash(&b)
                || a.board() != b.board()
                || a.castles().castling_rights() != b.castles().castling_rights()
            {
                fails.push(format!("{k} differs: {}", s(r, "input")));
            }
        }
    }
    tally("fen", fen_rows.len(), fails);
    let note = format!(
        "({unrepresentable} FENs have the side not to move in check: shakmaty cannot build them)"
    );

    let z = rows(&format!("{dir}/zobrist.ndjson"))?;
    let mut fails = vec![];
    for r in &z {
        let Some(p) = parse_fen_unchecked(s(r, "fen")) else {
            continue;
        };
        if hex(polyglot_hash(&p)) != s(r, "polyglot") {
            fails.push(format!(
                "polyglot {}: {} != {}",
                s(r, "name"),
                hex(polyglot_hash(&p)),
                s(r, "polyglot")
            ));
        }
        if hex(legal_hash(&p)) != s(r, "legal") {
            fails.push(format!(
                "legal {}: {} != {}",
                s(r, "name"),
                hex(legal_hash(&p)),
                s(r, "legal")
            ));
        }
    }
    tally("zobrist", z.len(), fails);

    let doc: Value = serde_json::from_str(&fs::read_to_string(zobrist_json)?)?;
    let starts = doc["chess960"].as_array().cloned().unwrap_or_default();
    let mut fails = vec![];
    for r in &starts {
        let p = fen_pos(s(r, "fen"))?;
        if hex(polyglot_hash(&p)) != s(r, "key") {
            fails.push(format!(
                "960 #{}: {} != {}",
                r["index"],
                hex(polyglot_hash(&p)),
                s(r, "key")
            ));
        }
    }
    tally("zobrist-960", starts.len(), fails);

    let lm = rows(&format!("{dir}/legal-moves.ndjson"))?;
    let mut fails = vec![];
    for r in &lm {
        let Some(p) = parse_fen_unchecked(s(r, "fen")) else {
            continue;
        };
        let got: Vec<String> = canonical_moves(&p)
            .iter()
            .map(|m| m.to_uci(CastlingMode::Chess960).to_string())
            .collect();
        let want: Vec<String> = r["moves"]
            .as_array()
            .cloned()
            .unwrap_or_default()
            .iter()
            .map(|m| m.as_str().unwrap_or_default().to_owned())
            .collect();
        if got != want {
            fails.push(format!("{}: {got:?} != {want:?}", s(r, "fen")));
        }
    }
    tally("legal-moves", lm.len(), fails);

    let games = rows(&format!("{dir}/games.ndjson"))?;
    let mut fails = vec![];
    for g in &games {
        let mut p = fen_pos(s(g, "fen"))?;
        let id = &g["id"];
        if hex(legal_hash(&p)) != g["legal"][0].as_str().unwrap_or_default() {
            fails.push(format!("game {id} start hash"));
        }
        let uci = g["uci"].as_array().cloned().unwrap_or_default();
        let mut encoded = String::new();
        for (ply, u) in uci.iter().enumerate() {
            let moves = canonical_moves(&p);
            let want_index = g["index"][ply].as_u64().unwrap_or(u64::MAX);
            let Some(m) = moves.get(usize::try_from(want_index)?).cloned() else {
                fails.push(format!(
                    "game {id} ply {ply}: index {want_index} out of range"
                ));
                break;
            };
            if m.to_uci(CastlingMode::Chess960).to_string() != u.as_str().unwrap_or_default() {
                fails.push(format!(
                    "game {id} ply {ply}: index {want_index} is {} not {u}",
                    m.to_uci(CastlingMode::Chess960)
                ));
                break;
            }
            let _ = write!(encoded, "{want_index:02x}");
            p.play_unchecked(m);
            if hex(legal_hash(&p)) != g["legal"][ply + 1].as_str().unwrap_or_default() {
                fails.push(format!("game {id} ply {ply}: hash differs"));
                break;
            }
        }
        if encoded != s(g, "encoded") {
            fails.push(format!("game {id}: encoded bytes differ"));
        }
    }
    tally("games", games.len(), fails);

    print!("{report}");
    println!("{note}");
    Ok(ok)
}

fn time<T>(label: &str, f: impl FnOnce() -> T) -> T {
    let t = Instant::now();
    let v = f();
    println!("{label:<34} {:>9.1} ms", t.elapsed().as_secs_f64() * 1000.0);
    v
}

fn bench(pgn: &str, games: u32) -> Res<()> {
    let start = fen_pos("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1")?;
    let kiwi = fen_pos("r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1")?;
    let n = time("perft start d5", || perft(&start, 5));
    assert_eq!(n, 4_865_609);
    let n = time("perft kiwipete d4", || perft(&kiwi, 4));
    assert_eq!(n, 4_085_603);
    let bytes = fs::read(pgn)?;
    let sum = time(&format!("replay+encode+hash {games} games"), || {
        replay(&bytes[..], games)
    })?;
    println!("  {sum:?}");
    let fens: Vec<&str> = include_str!("../../fens.txt").lines().collect();
    let calls = time("legal_move_count x 100k (FEN in)", || {
        let mut total = 0usize;
        for i in 0..100_000 {
            total += parse_fen(fens[i % fens.len()]).map_or(0, |p| p.legal_moves().len());
        }
        total
    });
    println!("  total moves {calls}");
    Ok(())
}

fn main() -> Res<()> {
    let args: Vec<String> = std::env::args().collect();
    match args.get(1).map(String::as_str) {
        Some("vectors") => {
            let ok = check(&args[2], &args[3])?;
            if !ok {
                std::process::exit(1);
            }
        }
        Some("bench") => bench(&args[2], args[3].parse()?)?,
        _ => eprintln!("usage: vectors <dir> <zobrist.json> | bench <pgn> <games>"),
    }
    Ok(())
}
