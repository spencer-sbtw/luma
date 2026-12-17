use super::{packet, Sample};
use std::collections::BTreeMap;
use std::time::{Duration, Instant};

pub(super) const LOSS: Duration = Duration::from_millis(2500);

struct Frame {
    cid: [u8; 16],
    sequence: u8,
    seen: Instant,
    slots: Vec<u8>,
}

pub(super) struct Streams(BTreeMap<u16, Option<Frame>>);

impl Streams {
    pub(super) fn subscribe(&mut self, universes: &[u16]) {
        self.0.retain(|u, _| universes.contains(u));
        for &u in universes {
            self.0.entry(u).or_default();
        }
    }

    pub fn new(universes: &[u16]) -> Self {
        Self(universes.iter().map(|u| (*u, None)).collect())
    }

    pub fn receive(&mut self, bytes: &[u8], now: Instant) {
        let Some(data) = packet::parse(bytes) else {
            return;
        };
        let Some(current) = self.0.get_mut(&data.universe) else {
            return;
        };
        if let Some(frame) = current {
            // Track the first active source. No priority selection or merge.
            let delta = data.sequence.wrapping_sub(frame.sequence) as i8;
            if now.duration_since(frame.seen) < LOSS
                && (frame.cid != data.cid || (-19..=0).contains(&delta))
            {
                return;
            }
            if data.terminated && frame.cid != data.cid {
                return;
            }
        }
        *current = (!data.terminated).then(|| Frame {
            cid: data.cid,
            sequence: data.sequence,
            seen: now,
            slots: data.slots.to_vec(),
        });
    }

    pub fn snapshot(&self, range: std::ops::Range<u16>, now: Instant) -> Vec<(u16, Vec<u8>)> {
        self.0
            .range(range)
            .filter_map(|(&u, frame)| {
                let frame = frame.as_ref()?;
                (now.duration_since(frame.seen) < LOSS).then(|| (u, frame.slots.clone()))
            })
            .collect()
    }

    #[cfg(test)]
    pub fn samples(&self, now: Instant) -> Vec<Sample> {
        self.filtered(now, |_| true)
    }

    pub fn filtered(&self, now: Instant, include: impl Fn(u16) -> bool) -> Vec<Sample> {
        self.0
            .iter()
            .filter_map(|(&universe, current)| {
                if !include(universe) {
                    return None;
                }
                let frame = current.as_ref()?;
                Some(Sample {
                    universe,
                    slots: frame.slots.clone(),
                    age_ms: now
                        .duration_since(frame.seen)
                        .as_millis()
                        .min(u32::MAX as u128) as u32,
                })
            })
            .collect()
    }
}
