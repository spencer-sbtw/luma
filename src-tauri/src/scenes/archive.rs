//! Binary, versioned storage for completed scenes. Never stores output authorization.
use super::{Scene, BUDGET, FPS};
use std::{
    collections::BTreeSet,
    io::{self, ErrorKind, Read, Write},
    sync::Arc,
};

pub(crate) const ENTRY: &str = "scenes/v1.bin";
pub(crate) const MAX_BYTES: u64 = BUDGET as u64;
const MAGIC: &[u8; 8] = b"LUMASC\x01\0";
const MAX_FRAMES: usize = 60 * FPS + 1;

#[derive(Default)]
pub(crate) struct SceneLibrary(pub(super) Vec<Scene>);

fn invalid() -> io::Error {
    ErrorKind::InvalidData.into()
}
fn read<const N: usize>(input: &mut impl Read) -> io::Result<[u8; N]> {
    let mut bytes = [0; N];
    input.read_exact(&mut bytes)?;
    Ok(bytes)
}
fn u16_at(input: &mut impl Read) -> io::Result<u16> {
    Ok(u16::from_le_bytes(read(input)?))
}
fn u32_at(input: &mut impl Read) -> io::Result<u32> {
    Ok(u32::from_le_bytes(read(input)?))
}
fn put16(output: &mut impl Write, value: usize) -> io::Result<()> {
    output.write_all(&u16::try_from(value).map_err(|_| invalid())?.to_le_bytes())
}
fn put32(output: &mut impl Write, value: u64) -> io::Result<()> {
    output.write_all(&u32::try_from(value).map_err(|_| invalid())?.to_le_bytes())
}

impl SceneLibrary {
    pub(crate) fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

    pub(crate) fn encoded_len(&self) -> u64 {
        10 + self
            .0
            .iter()
            .map(|s| {
                16 + s.name.len() as u64
                    + s.frames
                        .iter()
                        .map(|(_, frame)| {
                            6 + frame
                                .iter()
                                .map(|(_, slots)| 4 + slots.len() as u64)
                                .sum::<u64>()
                        })
                        .sum::<u64>()
            })
            .sum::<u64>()
    }

    pub(crate) fn write(&self, mut output: impl Write) -> io::Result<()> {
        output.write_all(MAGIC)?;
        put16(&mut output, self.0.len())?;
        for scene in &self.0 {
            put32(&mut output, scene.id.into())?;
            put16(&mut output, scene.name.len())?;
            output.write_all(scene.name.as_bytes())?;
            put16(&mut output, scene.first.into())?;
            put16(&mut output, scene.count.into())?;
            put32(&mut output, scene.duration_ms)?;
            put16(&mut output, scene.frames.len())?;
            for (time, frame) in scene.frames.iter() {
                put32(&mut output, *time)?;
                put16(&mut output, frame.len())?;
                for (universe, slots) in frame {
                    put16(&mut output, (*universe).into())?;
                    put16(&mut output, slots.len())?;
                    output.write_all(slots)?;
                }
            }
        }
        Ok(())
    }

    pub(crate) fn read(mut input: impl Read) -> io::Result<Self> {
        if &read::<8>(&mut input)? != MAGIC {
            return Err(invalid());
        }
        let count = usize::from(u16_at(&mut input)?);
        if !(1..=64).contains(&count) {
            return Err(invalid());
        }
        let mut ids = BTreeSet::new();
        let mut weight = 0usize;
        let mut scenes = Vec::with_capacity(count);
        for _ in 0..count {
            let id = u32_at(&mut input)?;
            let name_len = usize::from(u16_at(&mut input)?);
            if id == 0 || !ids.insert(id) || !(1..=128).contains(&name_len) {
                return Err(invalid());
            }
            let mut name = vec![0; name_len];
            input.read_exact(&mut name)?;
            let name = String::from_utf8(name).map_err(|_| invalid())?;
            let first = u16_at(&mut input)?;
            let count = u16_at(&mut input)?;
            let duration_ms = u64::from(u32_at(&mut input)?);
            let n = usize::from(u16_at(&mut input)?);
            let end = u32::from(first) + u32::from(count);
            if name.trim().is_empty()
                || name.chars().any(char::is_control)
                || first == 0
                || !(1..=512).contains(&count)
                || end > 64000
                || !(1..=60000).contains(&duration_ms)
                || !(1..=MAX_FRAMES).contains(&n)
            {
                return Err(invalid());
            }
            weight = weight.saturating_add(n * usize::from(count) * 640);
            if weight > BUDGET {
                return Err(invalid());
            }
            let mut previous_time = 0;
            let mut received = BTreeSet::new();
            let mut frames = Vec::with_capacity(n);
            for i in 0..n {
                let timestamp = u64::from(u32_at(&mut input)?);
                let channels = u16_at(&mut input)?;
                if (i == 0 && timestamp != 0)
                    || timestamp < previous_time
                    || timestamp > duration_ms
                    || channels > count
                {
                    return Err(invalid());
                }
                previous_time = timestamp;
                let mut frame = Vec::with_capacity(channels.into());
                let mut previous_universe = 0;
                for _ in 0..channels {
                    let u = u16_at(&mut input)?;
                    let len = usize::from(u16_at(&mut input)?);
                    if u < first || u32::from(u) >= end || u <= previous_universe || len > 512 {
                        return Err(invalid());
                    }
                    let mut slots = vec![0; len];
                    input.read_exact(&mut slots)?;
                    frame.push((u, slots));
                    received.insert(u);
                    previous_universe = u;
                }
                frames.push((timestamp, frame));
            }
            if received.is_empty() {
                return Err(invalid());
            }
            scenes.push(Scene {
                id,
                name,
                first,
                count,
                duration_ms,
                received: received.len(),
                frames: Arc::new(frames),
            });
        }
        // Reading through EOF verifies the ZIP entry checksum as well.
        if input.read(&mut [0])? != 0 {
            return Err(invalid());
        }
        Ok(Self(scenes))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preserves_exact_timing_and_levels_and_rejects_bad_records() {
        let frames = Arc::new(vec![
            (0, vec![]),
            (33, vec![(1, vec![0, 19]), (2, vec![255])]),
            (66, vec![(2, vec![0; 512])]),
        ]);
        let library = SceneLibrary(vec![Scene {
            id: 7,
            name: "Cue Δ".into(),
            first: 1,
            count: 2,
            duration_ms: 66,
            received: 2,
            frames: frames.clone(),
        }]);
        let mut bytes = vec![];
        library.write(&mut bytes).unwrap();
        assert_eq!(bytes.len() as u64, library.encoded_len());
        let decoded = SceneLibrary::read(&bytes[..]).unwrap();
        let s = &decoded.0[0];
        assert_eq!(
            (
                s.id,
                s.name.as_str(),
                s.first,
                s.count,
                s.received,
                s.duration_ms
            ),
            (7, "Cue Δ", 1, 2, 2, 66)
        );
        assert_eq!(s.frames, frames);
        assert!(SceneLibrary::read(&bytes[..bytes.len() - 1]).is_err());
        bytes.push(0);
        assert!(SceneLibrary::read(&bytes[..]).is_err());
        assert!(SceneLibrary::read(&b"LUMASC\x01\0\xff\xff"[..]).is_err());
    }
}
