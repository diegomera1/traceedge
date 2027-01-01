//! Fixed-width, little-endian equipment telemetry validator.
//! The public binary protocol is documented in docs/protocol.md.

pub const WIDTH: usize = 32;
pub const MAX_RECORDS: usize = 512;
pub const MAX_BYTES: usize = WIDTH * MAX_RECORDS;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum Verdict {
    Within = 0,
    Magic = 1,
    Version = 2,
    Metric = 3,
    Sensor = 4,
    Sequence = 5,
    Timestamp = 6,
    Reading = 7,
    Limits = 8,
    Battery = 9,
    Quality = 10,
    Reserved = 11,
    Below = 12,
    Above = 13,
}

#[inline]
fn u32_at(row: &[u8; WIDTH], position: usize) -> u32 {
    u32::from_le_bytes([
        row[position],
        row[position + 1],
        row[position + 2],
        row[position + 3],
    ])
}

/// Return the first structural failure, otherwise the process condition.
/// Control excursions are valid sensor observations.
#[inline]
pub fn validate(row: &[u8; WIDTH]) -> Verdict {
    if row[0] != b'T' || row[1] != b'E' {
        return Verdict::Magic;
    }
    if row[2] != 1 {
        return Verdict::Version;
    }
    let (lower, upper) = match row[3] {
        1 => (-80_000, 150_000),
        2 => (0, 10_000),
        3 => (0, 120_000),
        _ => return Verdict::Metric,
    };
    if !(1..=999_999).contains(&u32_at(row, 4)) {
        return Verdict::Sensor;
    }
    if u32_at(row, 8) == 0 {
        return Verdict::Sequence;
    }
    if !(1_577_836_800..4_102_444_800).contains(&u32_at(row, 12)) {
        return Verdict::Timestamp;
    }
    let value = u32_at(row, 16) as i32;
    let min = u32_at(row, 20) as i32;
    let max = u32_at(row, 24) as i32;
    if value < lower || value > upper {
        return Verdict::Reading;
    }
    if min < lower || max > upper || min >= max {
        return Verdict::Limits;
    }
    if !(1800..=5200).contains(&u16::from_le_bytes([row[28], row[29]])) {
        return Verdict::Battery;
    }
    if row[30] > 100 {
        return Verdict::Quality;
    }
    if row[31] != 0 {
        return Verdict::Reserved;
    }
    if value < min {
        Verdict::Below
    } else if value > max {
        Verdict::Above
    } else {
        Verdict::Within
    }
}

/// Validate without allocation. Refuse invalid lengths before any write.
pub fn batch(input: &[u8], output: &mut [u8]) -> Option<usize> {
    if input.is_empty()
        || input.len() > MAX_BYTES
        || !input.len().is_multiple_of(WIDTH)
        || output.len() < input.len() / WIDTH
    {
        return None;
    }
    for (index, row) in input.as_chunks::<WIDTH>().0.iter().enumerate() {
        output[index] = validate(row) as u8;
    }
    Some(input.len() / WIDTH)
}

#[cfg(target_arch = "wasm32")]
mod wasm {
    use super::*;
    use std::cell::RefCell;
    struct Workspace {
        input: [u8; MAX_BYTES],
        output: [u8; MAX_RECORDS],
    }
    thread_local! {
        static WORK: RefCell<Workspace> = const { RefCell::new(Workspace{
            input:[0;MAX_BYTES],output:[0;MAX_RECORDS],
        }) };
    }

    // SAFETY: this standalone module owns these unique export names.
    // Pointers are offsets into this instance's fixed, single-threaded workspace.
    #[unsafe(no_mangle)]
    pub extern "C" fn input_ptr() -> *mut u8 {
        WORK.with_borrow_mut(|w| w.input.as_mut_ptr())
    }
    #[unsafe(no_mangle)]
    pub extern "C" fn output_ptr() -> *const u8 {
        WORK.with_borrow(|w| w.output.as_ptr())
    }
    #[unsafe(no_mangle)]
    pub extern "C" fn validate_batch(bytes: usize) -> i32 {
        WORK.with_borrow_mut(|work| {
            let Some(input) = work.input.get(..bytes) else {
                return -1;
            };
            batch(input, &mut work.output).map_or(-1, |n| n as i32)
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn example() -> [u8; WIDTH] {
        let mut r = [0; WIDTH];
        r[..4].copy_from_slice(b"TE\x01\x01");
        for (i, v) in [7_i32, 100, 1_800_000_000, -2200, -3000, 5000]
            .iter()
            .enumerate()
        {
            r[4 + i * 4..8 + i * 4].copy_from_slice(&v.to_le_bytes());
        }
        r[28..30].copy_from_slice(&3600_u16.to_le_bytes());
        r[30] = 98;
        r
    }

    #[test]
    fn signed_temperature_and_inclusive_limits() {
        let mut r = example();
        assert_eq!(validate(&r), Verdict::Within);
        for (value, v) in [
            (-3001_i32, Verdict::Below),
            (-3000, Verdict::Within),
            (5000, Verdict::Within),
            (5001, Verdict::Above),
            (-80001, Verdict::Reading),
        ] {
            r[16..20].copy_from_slice(&value.to_le_bytes());
            assert_eq!(validate(&r), v);
        }
    }
    #[test]
    fn structural_errors_take_priority_over_alerts() {
        let mut r = example();
        r[16..20].copy_from_slice(&9000_i32.to_le_bytes());
        r[31] = 1;
        assert_eq!(validate(&r), Verdict::Reserved);
        r[30] = 255;
        assert_eq!(validate(&r), Verdict::Quality);
        r[2] = 2;
        assert_eq!(validate(&r), Verdict::Version);
    }
    #[test]
    fn unsigned_epoch_and_sequence_boundaries() {
        let mut r = example();
        r[8..12].copy_from_slice(&u32::MAX.to_le_bytes());
        r[12..16].copy_from_slice(&4_102_444_799_u32.to_le_bytes());
        assert_eq!(validate(&r), Verdict::Within);
        r[12..16].copy_from_slice(&4_102_444_800_u32.to_le_bytes());
        assert_eq!(validate(&r), Verdict::Timestamp);
    }
    #[test]
    fn batch_framing_and_no_partial_output() {
        let mut output = [231; MAX_RECORDS];
        assert_eq!(batch(&[], &mut output), None);
        assert_eq!(batch(&example()[..31], &mut output), None);
        assert_eq!(batch(&[0; MAX_BYTES + WIDTH], &mut output), None);
        assert!(output.iter().all(|x| *x == 231));
        assert_eq!(batch(&example(), &mut []), None);
        assert_eq!(
            batch(&example().repeat(MAX_RECORDS), &mut output),
            Some(MAX_RECORDS)
        );
        assert!(output.iter().all(|x| *x == 0));
    }
}
