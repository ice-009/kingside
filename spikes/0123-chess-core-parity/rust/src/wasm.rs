//! Hand-written WASM exports (no wasm-bindgen), so the benchmark sees the raw cost of crossing
//! the JS/WASM boundary: JS copies UTF-8 bytes into linear memory, calls, reads numbers back.
#![allow(unsafe_code, clippy::missing_safety_doc)]

use std::sync::atomic::{AtomicU64, Ordering};

use shakmaty::Position;

static LAST: [AtomicU64; 4] = [const { AtomicU64::new(0) }; 4];

#[unsafe(no_mangle)]
pub extern "C" fn alloc(len: usize) -> *mut u8 {
    let mut buf = Vec::<u8>::with_capacity(len);
    let ptr = buf.as_mut_ptr();
    std::mem::forget(buf);
    ptr
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn dealloc(ptr: *mut u8, len: usize) {
    drop(unsafe { Vec::from_raw_parts(ptr, 0, len) });
}

unsafe fn text<'a>(ptr: *const u8, len: usize) -> &'a str {
    std::str::from_utf8(unsafe { std::slice::from_raw_parts(ptr, len) }).unwrap_or("")
}

/// Perft from a FEN, or `u64::MAX` for a bad FEN.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn perft(ptr: *const u8, len: usize, depth: u32) -> u64 {
    crate::parse_fen(unsafe { text(ptr, len) }).map_or(u64::MAX, |p| crate::perft(&p, depth))
}

/// Parse a FEN and count legal moves: one "UI-sized" call, dominated by boundary cost.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn legal_move_count(ptr: *const u8, len: usize) -> u32 {
    crate::parse_fen(unsafe { text(ptr, len) }).map_or(u32::MAX, |p| {
        u32::try_from(p.legal_moves().len()).unwrap_or(u32::MAX)
    })
}

/// Replays PGN text; read the results with `last(i)`: 0 plies, 1 checksum, 2 differs, 3 max moves.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn replay(ptr: *const u8, len: usize, max_games: u32) -> u32 {
    let bytes = unsafe { std::slice::from_raw_parts(ptr, len) };
    let s = crate::replay(bytes, max_games).unwrap_or_default();
    for (slot, v) in LAST.iter().zip([
        s.plies,
        s.checksum,
        s.hash_flavour_differs,
        u64::from(s.max_legal_moves),
    ]) {
        slot.store(v, Ordering::Relaxed);
    }
    s.games
}

#[unsafe(no_mangle)]
pub extern "C" fn last(i: usize) -> u64 {
    LAST.get(i).map_or(0, |a| a.load(Ordering::Relaxed))
}
