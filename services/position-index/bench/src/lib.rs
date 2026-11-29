//! Storage-engine benchmark for the position index (spike #92).
//!
//! The pipeline: PGN stream -> Zobrist hashes per position ([`pgn`]) -> sorted posting lists in a
//! flat file ([`dataset`]) -> loaded into each engine ([`engines`]) and measured ([`runner`]).
//! [`selfcheck`] proves the index answers like a brute-force scan on generated games.

// A benchmark harness does a lot of count-to-float and u64-to-u32 arithmetic on values that are
// bounded by construction (game ids fit u32, byte counts fit f64 exactly below 2^53).
#![allow(
    clippy::cast_possible_truncation,
    clippy::cast_precision_loss,
    clippy::cast_sign_loss,
    clippy::cast_possible_wrap,
    clippy::similar_names,
    clippy::too_many_lines
)]

pub mod dataset;
pub mod encoding;
pub mod engines;
pub mod pgn;
pub mod runner;
pub mod selfcheck;
