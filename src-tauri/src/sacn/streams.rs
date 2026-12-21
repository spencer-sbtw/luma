use super::{packet, Sample};
use std::cmp::Reverse;
use std::collections::BTreeMap;
use std::net::IpAddr;
use std::time::{Duration, Instant};

pub(super) const LOSS: Duration = Duration::from_millis(2500);
const MAX_SOURCES: usize = 8;

struct Recorded {
    cid: [u8; 16],
    seen: Instant,
    sequence: u8,
    slots: Vec<u8>,
}

struct Source {
    first: Instant,
    seen: Instant,
    sequence: u8,
    priority: u8,
    name: String,
    ip: Option<IpAddr>,
    slots: Vec<u8>,
}

// Recording intentionally keeps its existing first-active-source rule.
#[derive(Default)]
struct Universe {
    record: Option<Recorded>,
    observed: BTreeMap<[u8; 16], Source>,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceSample {
    cid: String,
    name: String,
    ip: Option<IpAddr>,
    priority: u8,
    age_ms: u32,
    slots: Vec<u8>,
    automatic: bool,
}

pub(super) struct Streams(BTreeMap<u16, Universe>);

fn age_ms(now: Instant, seen: Instant) -> u32 {
    now.duration_since(seen).as_millis().min(u32::MAX as u128) as u32
}

fn late(sequence: u8, last: u8) -> bool {
    (-19..=0).contains(&(sequence.wrapping_sub(last) as i8))
}

impl Universe {
    fn record(&mut self, data: &packet::Data<'_>, now: Instant) {
        if let Some(frame) = &self.record {
            if now.duration_since(frame.seen) < LOSS
                && (frame.cid != data.cid || late(data.sequence, frame.sequence))
            {
                return;
            }
            if data.terminated && frame.cid != data.cid {
                return;
            }
        }
        self.record = (!data.terminated).then(|| Recorded {
            cid: data.cid,
            sequence: data.sequence,
            seen: now,
            slots: data.slots.to_vec(),
        });
    }

    fn observe(&mut self, data: &packet::Data<'_>, now: Instant, ip: Option<IpAddr>) {
        self.observed
            .retain(|_, source| now.duration_since(source.seen) < LOSS);
        if let Some(source) = self.observed.get(&data.cid) {
            if now.duration_since(source.seen) < LOSS && late(data.sequence, source.sequence) {
                return;
            }
        }
        if data.terminated {
            self.observed.remove(&data.cid);
            return;
        }

        let existing = self.observed.get(&data.cid);
        let first = existing
            .filter(|s| now.duration_since(s.seen) < LOSS)
            .map_or(now, |source| source.first);
        if existing.is_none() && self.observed.len() >= MAX_SOURCES {
            let Some((&weak, weakest)) = self.observed.iter().min_by_key(|(cid, source)| {
                (
                    now.duration_since(source.seen) < LOSS,
                    source.priority,
                    Reverse(source.first),
                    Reverse(**cid),
                )
            }) else {
                return;
            };
            if now.duration_since(weakest.seen) < LOSS && weakest.priority >= data.priority {
                return;
            }
            self.observed.remove(&weak);
        }

        let name = String::from_utf8_lossy(data.name)
            .chars()
            .filter(|c| !c.is_control())
            .collect();
        self.observed.insert(
            data.cid,
            Source {
                first,
                seen: now,
                sequence: data.sequence,
                priority: data.priority,
                name,
                ip,
                slots: data.slots.to_vec(),
            },
        );
    }

    fn automatic(&self, now: Instant) -> Option<(&[u8; 16], &Source)> {
        self.observed
            .iter()
            .filter(|(_, source)| now.duration_since(source.seen) < LOSS)
            .min_by_key(|(cid, source)| (Reverse(source.priority), source.first, **cid))
    }
}

impl Streams {
    pub(super) fn subscribe(&mut self, universes: &[u16]) {
        self.0.retain(|u, _| universes.contains(u));
        for &u in universes {
            self.0.entry(u).or_default();
        }
    }

    pub fn new(universes: &[u16]) -> Self {
        Self(
            universes
                .iter()
                .map(|u| (*u, Universe::default()))
                .collect(),
        )
    }

    #[cfg(test)]
    pub fn receive(&mut self, bytes: &[u8], now: Instant) {
        self.receive_from(bytes, now, None);
    }

    pub fn receive_from(&mut self, bytes: &[u8], now: Instant, ip: Option<IpAddr>) {
        let Some(data) = packet::parse(bytes) else {
            return;
        };
        let Some(universe) = self.0.get_mut(&data.universe) else {
            return;
        };
        universe.record(&data, now);
        universe.observe(&data, now, ip);
    }

    pub fn snapshot(&self, range: std::ops::Range<u16>, now: Instant) -> Vec<(u16, Vec<u8>)> {
        self.0
            .range(range)
            .filter_map(|(&u, state)| {
                let frame = state.record.as_ref()?;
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
            .filter_map(|(&universe, state)| {
                if !include(universe) {
                    return None;
                }
                let source = state
                    .automatic(now)
                    .map(|(_, source)| source)
                    .or_else(|| state.observed.values().max_by_key(|source| source.seen))?;
                Some(Sample {
                    universe,
                    slots: source.slots.clone(),
                    age_ms: age_ms(now, source.seen),
                })
            })
            .collect()
    }

    pub fn sources(&self, universe: u16, now: Instant) -> Vec<SourceSample> {
        let Some(state) = self.0.get(&universe) else {
            return Vec::new();
        };
        let automatic = state.automatic(now).map(|(cid, _)| cid);
        let mut observed: Vec<_> = state
            .observed
            .iter()
            .filter(|(_, source)| now.duration_since(source.seen) < LOSS)
            .collect();
        observed.sort_by_key(|(cid, source)| (Reverse(source.priority), source.first, **cid));
        observed
            .into_iter()
            .map(|(cid, source)| SourceSample {
                cid: cid
                    .iter()
                    .map(|b| format!("{b:02x}"))
                    .collect::<Vec<_>>()
                    .concat(),
                name: source.name.clone(),
                ip: source.ip,
                priority: source.priority,
                slots: source.slots.clone(),
                age_ms: age_ms(now, source.seen),
                automatic: automatic == Some(cid),
            })
            .collect()
    }
}
