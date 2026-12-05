# Spike #123: chess-core (TypeScript) vs shakmaty (Rust), natively and as WASM

Throwaway measurement code behind [ADR 0009](../../docs/adr/0009-one-chess-spec-two-implementations.md). It is not part of the pnpm or Cargo workspaces, so CI never builds it. Keep it until #390 and #130 have moved the parity checks into real tests, then delete it.

| Path | What it is |
| --- | --- |
| `rust/src/lib.rs` | The spec in Rust on top of shakmaty: canonical move order, both hash flavours, a PGN replay that folds every move index and position key into one checksum |
| `rust/src/wasm.rs` | Hand-written WASM exports (no wasm-bindgen), so the boundary cost is visible |
| `rust/src/main.rs` | `vectors`: checks `test-vectors/` with shakmaty. `bench`: native timings |
| `bench.ts` | chess-core vs the WASM build in Node, plus cold start |
| `fens.txt` | the positions from `test-vectors/legal-moves.ndjson`, used by both benchmarks |

## Run it

```sh
rustup target add wasm32-unknown-unknown      # once, for the pinned toolchain
cd spikes/0123-chess-core-parity/rust
cargo run --release -- vectors ../../../test-vectors ../../../packages/chess-core/test-vectors/zobrist.json
cargo build --lib --release --target wasm32-unknown-unknown
cp target/wasm32-unknown-unknown/release/chess_core_parity_spike.wasm ../spike.wasm

# A PGN sample, outside the repo (about 210 MB download; the #92 benchmark uses the same file):
unzip -p ~/Developer/kingside-data/elite/lichess_elite_2021-06.zip | head -c 12000000 > /tmp/elite-sample.pgn

cargo run --release -- bench /tmp/elite-sample.pgn 10000
cd ../../.. && node spikes/0123-chess-core-parity/bench.ts /tmp/elite-sample.pgn 10000 spikes/0123-chess-core-parity/spike.wasm
```

The script prints `checksum MATCHES chess-core` when TypeScript and Rust computed the same canonical index and position key for every ply.

Notes:

- `pgn-reader` depends on shakmaty with default features, so the `magics` feature (the 694 KiB attack table) cannot be turned off here. Cargo unifies features across the dependency graph.
- For an `opt-level = "s"` build, set `CARGO_PROFILE_RELEASE_OPT_LEVEL=s`. It is 2% smaller after gzip and about 20% slower.
