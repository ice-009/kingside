//! Posting-list encodings: how a sorted list of game IDs becomes bytes.
//!
//! Three candidates from issue #92:
//!
//! * **Delta + varint**: store the first ID, then the gaps. Small gaps take one byte.
//! * **Roaring**: a compressed bitmap that picks array, bitmap or run containers per 64K chunk.
//! * **Elias-Fano**: not implemented as a codec; only its size is computed from the
//!   textbook formula so it can be compared.

use std::error::Error;

use roaring::RoaringBitmap;

/// Boxed error used across the harness (this is a benchmark, not a library API).
pub type BoxError = Box<dyn Error + Send + Sync>;

/// Which byte format a posting list is stored in.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Encoding {
    /// First ID, then gaps, each as a LEB128 varint.
    Varint,
    /// Serialized `RoaringBitmap` after `run_optimize`.
    Roaring,
}

impl Encoding {
    /// Parses the `--encoding` flag value.
    ///
    /// # Errors
    /// Returns an error for an unknown name.
    pub fn parse(s: &str) -> Result<Self, BoxError> {
        match s {
            "varint" => Ok(Self::Varint),
            "roaring" => Ok(Self::Roaring),
            other => Err(format!("unknown encoding {other:?} (varint|roaring)").into()),
        }
    }

    /// Encodes strictly increasing IDs.
    ///
    /// # Errors
    /// Returns an error if the IDs are not strictly increasing.
    pub fn encode(self, ids: &[u32]) -> Result<Vec<u8>, BoxError> {
        match self {
            Self::Varint => varint_encode(ids),
            Self::Roaring => roaring_encode(ids),
        }
    }

    /// Decodes bytes back to the sorted IDs.
    ///
    /// # Errors
    /// Returns an error for truncated or corrupt input.
    pub fn decode(self, bytes: &[u8]) -> Result<Vec<u32>, BoxError> {
        match self {
            Self::Varint => varint_decode(bytes),
            Self::Roaring => Ok(RoaringBitmap::deserialize_from(bytes)?.iter().collect()),
        }
    }

    /// Union of an existing list and new IDs (the logical "append game" operation).
    ///
    /// # Errors
    /// Returns an error if the existing bytes are corrupt.
    pub fn merge(self, existing: Option<&[u8]>, add: &[u32]) -> Result<Vec<u8>, BoxError> {
        let mut ids = match existing {
            Some(b) => self.decode(b)?,
            None => Vec::new(),
        };
        // New games always have larger IDs, so this is normally a pure append.
        let needs_sort = ids
            .last()
            .is_some_and(|&l| add.first().is_some_and(|&f| f <= l));
        ids.extend_from_slice(add);
        if needs_sort {
            ids.sort_unstable();
            ids.dedup();
        }
        self.encode(&ids)
    }
}

fn put_varint(out: &mut Vec<u8>, mut v: u32) {
    while v >= 0x80 {
        out.push((v & 0x7f) as u8 | 0x80);
        v >>= 7;
    }
    out.push(v as u8);
}

/// Delta + varint encoding of strictly increasing IDs.
///
/// # Errors
/// Returns an error if the IDs are not strictly increasing.
pub fn varint_encode(ids: &[u32]) -> Result<Vec<u8>, BoxError> {
    let mut out = Vec::with_capacity(ids.len() + 4);
    let mut prev = 0u32;
    for (i, &id) in ids.iter().enumerate() {
        if i == 0 {
            put_varint(&mut out, id);
        } else {
            if id <= prev {
                return Err("posting list must be strictly increasing".into());
            }
            put_varint(&mut out, id - prev);
        }
        prev = id;
    }
    Ok(out)
}

/// Inverse of [`varint_encode`].
///
/// # Errors
/// Returns an error for a truncated or oversized varint.
pub fn varint_decode(bytes: &[u8]) -> Result<Vec<u32>, BoxError> {
    let mut out = Vec::with_capacity(bytes.len());
    let (mut cur, mut shift, mut acc) = (0u32, 0u32, 0u32);
    let mut pending = false;
    for &b in bytes {
        if shift > 28 {
            return Err("varint too long".into());
        }
        acc |= u32::from(b & 0x7f) << shift;
        if b & 0x80 == 0 {
            cur = if out.is_empty() {
                acc
            } else {
                cur.wrapping_add(acc)
            };
            out.push(cur);
            (shift, acc, pending) = (0, 0, false);
        } else {
            shift += 7;
            pending = true;
        }
    }
    if pending {
        return Err("truncated varint".into());
    }
    Ok(out)
}

/// Serialized, run-optimized Roaring bitmap of sorted IDs.
///
/// # Errors
/// Returns an error if the IDs are not strictly increasing.
pub fn roaring_encode(ids: &[u32]) -> Result<Vec<u8>, BoxError> {
    let mut bm = RoaringBitmap::from_sorted_iter(ids.iter().copied())
        .map_err(|e| format!("posting list must be strictly increasing: {e:?}"))?;
    bm.optimize();
    let mut out = Vec::with_capacity(bm.serialized_size());
    bm.serialize_into(&mut out)?;
    Ok(out)
}

/// Size in bytes of a plain Elias-Fano encoding of `n` values below `universe`:
/// `n * (2 + ceil(log2(universe / n)))` bits, rounded up to bytes.
#[must_use]
pub fn elias_fano_bytes(n: usize, universe: u64) -> usize {
    if n == 0 {
        return 0;
    }
    let ratio = (universe as f64 / n as f64).max(1.0);
    let low_bits = ratio.log2().ceil() as usize;
    (n * (2 + low_bits)).div_ceil(8)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip_both_encodings() -> Result<(), BoxError> {
        let ids = [0u32, 1, 5, 130, 131, 70_000, 1_000_000];
        for enc in [Encoding::Varint, Encoding::Roaring] {
            assert_eq!(enc.decode(&enc.encode(&ids)?)?, ids);
        }
        Ok(())
    }

    #[test]
    fn merge_appends_and_deduplicates() -> Result<(), BoxError> {
        for enc in [Encoding::Varint, Encoding::Roaring] {
            let base = enc.encode(&[1, 4, 9])?;
            let merged = enc.merge(Some(&base), &[9, 12])?;
            assert_eq!(enc.decode(&merged)?, [1, 4, 9, 12]);
            assert_eq!(enc.decode(&enc.merge(None, &[3])?)?, [3]);
        }
        Ok(())
    }

    #[test]
    fn varint_rejects_bad_input() {
        assert!(varint_encode(&[5, 5]).is_err());
        assert!(varint_decode(&[0x80]).is_err());
    }

    #[test]
    fn varint_is_one_byte_for_small_gaps() -> Result<(), BoxError> {
        assert_eq!(varint_encode(&[100, 101, 130])?.len(), 3);
        Ok(())
    }

    #[test]
    fn elias_fano_formula() {
        // 1000 of 1_000_000: ceil(log2(1000)) = 10 low bits + 2 = 12 bits each.
        assert_eq!(elias_fano_bytes(1000, 1_000_000), 1500);
    }
}
