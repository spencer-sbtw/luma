//! Explicit, local-only fixture highlight. Never transmits without PIN and a fresh, unambiguous baseline.
use crate::{
    monitor::Monitor,
    persistence::{FixtureAttributeV1 as Attr, ProjectV1, ProtocolAddressV1},
    sacn::{Output, SourceSample},
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, BTreeSet},
    path::PathBuf,
    sync::{Arc, Mutex, MutexGuard},
    thread,
    time::{Duration, Instant},
};
const TTL: Duration = Duration::from_secs(120);
const FRESH_MS: u32 = 500;
type Targets = BTreeMap<u16, BTreeSet<u16>>;
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct PinRecord {
    salt: [u8; 16],
    hash: [u8; 32],
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    configured: bool,
    armed: bool,
    remaining_ms: u64,
    warning: Option<&'static str>,
}
trait Sender: Send {
    fn cid(&self) -> String;
    fn send(&mut self, u: u16, slots: &[u8], end: bool) -> bool;
}
impl Sender for Output {
    fn cid(&self) -> String {
        self.cid_hex()
    }
    fn send(&mut self, u: u16, slots: &[u8], end: bool) -> bool {
        Output::send(self, u, slots, end).is_ok()
    }
}
struct Active {
    output: Box<dyn Sender>,
    priority: u8,
    until: Instant,
    targets: Targets,
    sent: BTreeMap<u16, (String, Vec<u8>)>,
}
impl Active {
    fn terminate(&mut self, u: u16) {
        if let Some((_, slots)) = self.sent.remove(&u) {
            for _ in 0..3 {
                self.output.send(u, &slots, true);
            }
        }
    }
}
impl Drop for Active {
    fn drop(&mut self) {
        for u in self.sent.keys().copied().collect::<Vec<_>>() {
            self.terminate(u);
        }
    }
}
struct State {
    path: Option<PathBuf>,
    pin: Option<PinRecord>,
    pin_error: bool,
    failed: u8,
    retry_after: Option<Instant>,
    active: Option<Active>,
    warning: Option<&'static str>,
}
pub struct Highlight {
    inner: Arc<Mutex<State>>,
}
fn hash(pin: &str, salt: &[u8; 16]) -> [u8; 32] {
    let mut h = Sha256::new();
    h.update(b"Luma highlight PIN v1");
    h.update(salt);
    h.update(pin.as_bytes());
    let mut out: [u8; 32] = h.finalize().into();
    for _ in 0..100_000 {
        let mut h = Sha256::new();
        h.update(out);
        h.update(salt);
        h.update(pin.as_bytes());
        out = h.finalize().into();
    }
    out
}
fn valid_pin(pin: &str) -> bool {
    (6..=12).contains(&pin.len()) && pin.bytes().all(|b| b.is_ascii_digit())
}
fn targets(project: &ProjectV1, ids: &[String]) -> Result<Targets, &'static str> {
    if ids.len() > crate::MAX_FIXTURES {
        return Err("Too many selected fixtures");
    }
    let mut result = Targets::new();
    let mut unique = BTreeSet::new();
    for id in ids {
        if !unique.insert(id) {
            continue;
        }
        let f = project
            .fixtures
            .iter()
            .find(|f| &f.id == id)
            .ok_or("Unknown selected fixture")?;
        if f.patch_breaks.len() != 1 {
            return Err("Highlight requires a single verified patch break");
        }
        let b = &f.patch_breaks[0];
        let ProtocolAddressV1::Sacn { universe } = b.protocol_address else {
            return Err("Highlight requires sACN patch");
        };
        let m = project
            .fixture_types
            .iter()
            .find(|t| t.id == f.type_id)
            .and_then(|t| t.modes.iter().find(|m| m.id == f.mode_id))
            .ok_or("Unknown fixture mode")?;
        if m.footprint != b.footprint
            || b.address == 0
            || b.footprint == 0
            || u32::from(b.address) + u32::from(b.footprint) > 513
            || !(1..=63999).contains(&universe)
        {
            return Err("Invalid fixture patch");
        }
        let add = |attr: &Attr, off: u16| -> Result<Option<u16>, &'static str> {
            if off == 0 || off > m.footprint {
                return Err("Invalid mapped offset");
            }
            Ok(matches!(
                attr,
                Attr::Intensity | Attr::Red | Attr::Green | Attr::Blue | Attr::White
            )
            .then_some(b.address + off - 1))
        };
        let before = result.get(&universe).map_or(0, |s| s.len());
        let s = result.entry(universe).or_default();
        for (k, v) in &m.channels {
            if let Some(slot) = add(k, *v)? {
                s.insert(slot);
            }
        }
        for cell in &m.pixels {
            for (k, v) in cell {
                if let Some(slot) = add(k, *v)? {
                    s.insert(slot);
                }
            }
        }
        if s.len() == before {
            return Err("Selected fixture has no mapped highlight attributes");
        }
    }
    if result.len() > 64 {
        return Err("Highlight limited to 64 monitored universes");
    }
    Ok(result)
}
fn baseline(sources: &[SourceSample], own: &str, priority: u8) -> Option<(String, Vec<u8>)> {
    if sources.len() >= 8 {
        return None;
    }
    let mut candidates: Vec<_> = sources.iter().filter(|s| s.cid != own).collect();
    candidates.sort_by_key(|s| std::cmp::Reverse(s.priority));
    let top = *candidates.first()?;
    if top.age_ms > FRESH_MS
        || top.slots.len() != 512
        || priority <= top.priority
        || candidates
            .get(1)
            .is_some_and(|s| s.priority == top.priority)
    {
        return None;
    }
    Some((top.cid.clone(), top.slots.clone()))
}
impl State {
    fn status(&self) -> Status {
        Status {
            configured: self.pin.is_some(),
            armed: self.active.is_some(),
            remaining_ms: self.active.as_ref().map_or(0, |a| {
                a.until
                    .saturating_duration_since(Instant::now())
                    .as_millis() as u64
            }),
            warning: self.warning,
        }
    }
    fn verify(&mut self, pin: &str) -> bool {
        let now = Instant::now();
        if self.retry_after.is_some_and(|t| now < t) || !valid_pin(pin) {
            return false;
        }
        let Some(rec) = &self.pin else { return false };
        let actual = hash(pin, &rec.salt);
        let same = actual
            .iter()
            .zip(rec.hash)
            .fold(0u8, |d, (a, b)| d | (a ^ b))
            == 0;
        if same {
            self.failed = 0;
            self.retry_after = None;
        } else {
            self.failed = self.failed.saturating_add(1);
            if self.failed >= 5 {
                self.retry_after = Some(now + Duration::from_secs(60));
            }
        }
        same
    }
    fn tick(&mut self, now: Instant, sources: impl Fn(u16) -> Option<Vec<SourceSample>>) {
        let Some(a) = &mut self.active else { return };
        if now >= a.until {
            self.active = None;
            self.warning = Some("Highlight expired");
            return;
        }
        let own = a.output.cid();
        let mut frames = Vec::new();
        for (&u, selected) in &a.targets {
            let Some((cid, mut slots)) = sources(u).and_then(|s| baseline(&s, &own, a.priority))
            else {
                self.active = None;
                self.warning =
                    Some("Highlight stopped: missing, stale, partial or conflicting baseline");
                return;
            };
            if a.sent.get(&u).is_some_and(|(prior, _)| prior != &cid) {
                self.active = None;
                self.warning = Some("Highlight stopped: baseline source changed");
                return;
            }
            for &slot in selected {
                slots[usize::from(slot - 1)] = 255;
            }
            frames.push((u, cid, slots));
        }
        for (u, cid, slots) in frames {
            if !a.output.send(u, &slots, false) {
                self.active = None;
                self.warning = Some("Highlight stopped: output failed");
                return;
            }
            a.sent.insert(u, (cid, slots));
        }
    }
}
impl Highlight {
    pub fn new(path: Option<PathBuf>, monitor: Arc<Monitor>) -> Self {
        let (pin, pin_error) = match &path {
            Some(p) => match std::fs::read(p) {
                Ok(bytes) if bytes.len() <= 4096 => match serde_json::from_slice(&bytes) {
                    Ok(pin) => (Some(pin), false),
                    Err(_) => (None, true),
                },
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => (None, false),
                _ => (None, true),
            },
            None => (None, true),
        };
        let inner = Arc::new(Mutex::new(State {
            path,
            pin,
            pin_error,
            failed: 0,
            retry_after: None,
            active: None,
            warning: if pin_error {
                Some("Highlight PIN settings unavailable")
            } else {
                None
            },
        }));
        let weak = Arc::downgrade(&inner);
        thread::spawn(move || {
            while let Some(state) = weak.upgrade() {
                if let Ok(mut s) = state.lock() {
                    s.tick(Instant::now(), |u| monitor.sources(u).ok());
                } else {
                    break;
                }
                drop(state);
                thread::sleep(Duration::from_millis(50));
            }
        });
        Self { inner }
    }
    fn lock(&self) -> Result<MutexGuard<'_, State>, &'static str> {
        self.inner.lock().map_err(|_| "Highlight unavailable")
    }
    pub fn status(&self) -> Result<Status, &'static str> {
        Ok(self.lock()?.status())
    }
    pub fn verify_pin(&self, pin: &str) -> Result<bool, &'static str> {
        Ok(self.lock()?.verify(pin))
    }
    pub fn set_pin(&self, current: Option<&str>, new_pin: &str) -> Result<Status, &'static str> {
        let mut s = self.lock()?;
        if s.pin_error
            || !valid_pin(new_pin)
            || s.pin.is_some() && !current.is_some_and(|pin| s.verify(pin))
        {
            return Err("PIN unavailable, invalid or not verified");
        }
        s.active = None;
        let mut salt = [0; 16];
        getrandom::fill(&mut salt).map_err(|_| "Could not secure PIN")?;
        let record = PinRecord {
            salt,
            hash: hash(new_pin, &salt),
        };
        let p = s.path.as_ref().ok_or("PIN settings unavailable")?;
        std::fs::create_dir_all(p.parent().ok_or("PIN settings unavailable")?)
            .map_err(|_| "PIN settings unavailable")?;
        let bytes = serde_json::to_vec(&record).map_err(|_| "PIN settings unavailable")?;
        std::fs::write(p, bytes).map_err(|_| "PIN settings unavailable")?;
        s.pin = Some(record);
        s.warning = None;
        Ok(s.status())
    }
    pub fn arm(
        &self,
        pin: &str,
        source_ip: &str,
        destination: &str,
        priority: u8,
        scene_idle: impl FnOnce() -> bool,
    ) -> Result<Status, &'static str> {
        let mut s = self.lock()?;
        if !s.verify(pin) {
            return Err("PIN not verified or rate limited");
        }
        if !scene_idle() {
            return Err("Disarm and stop scenes first");
        }
        let output = Output::new(destination, priority, source_ip)
            .map_err(|_| "Output destination or interface unavailable")?;
        s.active = Some(Active {
            output: Box::new(output),
            priority,
            until: Instant::now() + TTL,
            targets: Targets::new(),
            sent: BTreeMap::new(),
        });
        s.warning = None;
        Ok(s.status())
    }
    pub fn selection(&self, project: &ProjectV1, ids: &[String]) -> Result<Status, &'static str> {
        let mut s = self.lock()?;
        let next = match targets(project, ids) {
            Ok(t) => t,
            Err(e) => {
                s.active = None;
                return Err(e);
            }
        };
        if s.active.as_ref().is_some_and(|a| Instant::now() >= a.until) {
            s.active = None;
            return Err("Highlight expired");
        }
        let a = s.active.as_mut().ok_or("Highlight is not armed")?;
        if a.targets != next {
            for u in a.sent.keys().copied().collect::<Vec<_>>() {
                if a.targets.get(&u) != next.get(&u) {
                    a.terminate(u);
                }
            }
            a.targets = next;
            a.until = Instant::now() + TTL;
        }
        Ok(s.status())
    }
    pub fn disable(&self) -> Result<Status, &'static str> {
        let mut s = self.lock()?;
        s.active = None;
        Ok(s.status())
    }
    pub fn scene_guard<T>(
        &self,
        blocked: bool,
        run: impl FnOnce() -> Result<T, String>,
    ) -> Result<T, String> {
        let s = self.lock()?;
        if blocked && s.active.is_some() {
            return Err(
                "Disable fixture highlight before arming, recording or playing a scene".into(),
            );
        }
        run()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;
    struct Fake {
        log: Arc<Mutex<Vec<(u16, Vec<u8>, bool)>>>,
    }
    impl Sender for Fake {
        fn cid(&self) -> String {
            "self".into()
        }
        fn send(&mut self, u: u16, s: &[u8], end: bool) -> bool {
            self.log.lock().unwrap().push((u, s.to_vec(), end));
            true
        }
    }
    fn source(cid: &str, priority: u8, age_ms: u32, slots: Vec<u8>) -> SourceSample {
        SourceSample::test_sample(cid, priority, age_ms, slots)
    }
    fn state(now: Instant) -> (State, Arc<Mutex<Vec<(u16, Vec<u8>, bool)>>>) {
        let log = Arc::new(Mutex::new(Vec::new()));
        let s = State {
            path: None,
            pin: None,
            pin_error: false,
            failed: 0,
            retry_after: None,
            warning: None,
            active: Some(Active {
                output: Box::new(Fake { log: log.clone() }),
                priority: 120,
                until: now + TTL,
                targets: BTreeMap::from([(1, BTreeSet::from([2, 7]))]),
                sent: BTreeMap::new(),
            }),
        };
        (s, log)
    }
    #[test]
    fn output_only_selected_slots_and_terminates_on_expiry() {
        let now = Instant::now();
        let (mut s, log) = state(now);
        s.tick(now, |_| {
            Some(vec![
                source("desk", 100, 0, vec![42; 512]),
                source("self", 120, 0, vec![99; 512]),
            ])
        });
        let sent = log.lock().unwrap()[0].1.clone();
        assert_eq!(sent[1], 255);
        assert_eq!(sent[6], 255);
        assert_eq!(sent.iter().filter(|&&n| n == 42).count(), 510);
        s.tick(now + TTL, |_| panic!("expired shouldn't read"));
        assert!(s.active.is_none());
        assert_eq!(log.lock().unwrap().iter().filter(|f| f.2).count(), 3);
    }
    #[test]
    fn missing_partial_stale_conflicting_and_lower_priority_never_send() {
        let now = Instant::now();
        for samples in [
            vec![],
            vec![source("a", 100, 501, vec![0; 512])],
            vec![source("a", 100, 0, vec![0; 511])],
            vec![
                source("a", 100, 0, vec![0; 512]),
                source("b", 100, 0, vec![0; 512]),
            ],
            vec![source("a", 120, 0, vec![0; 512])],
        ] {
            let (mut s, log) = state(now);
            s.tick(now, |_| Some(samples.clone()));
            assert!(s.active.is_none());
            assert!(log.lock().unwrap().is_empty());
        }
    }
    #[test]
    fn pin_checks_are_salted_and_bounded_without_arming_output() {
        let now = Instant::now();
        let (mut s, _) = state(now);
        s.active = None;
        let pin = "012345";
        let salt = [13; 16];
        assert!(valid_pin(pin));
        assert!(!valid_pin("1234"));
        assert_ne!(hash(pin, &salt), hash(pin, &[14; 16]));
        let rec = PinRecord {
            salt,
            hash: hash(pin, &salt),
        };
        let stored = serde_json::to_string(&rec).unwrap();
        assert!(!stored.contains(pin));
        s.pin = Some(rec);
        for _ in 0..5 {
            assert!(!s.verify("654321"));
        }
        assert!(!s.verify(pin)); // A correct PIN is still rate limited.
        s.retry_after = Some(now - Duration::from_secs(1));
        assert!(s.verify(pin));
        assert!(s.active.is_none());
    }
    #[test]
    fn changed_source_terminates_without_sending_new_frame() {
        let now = Instant::now();
        let (mut s, log) = state(now);
        s.tick(now, |_| Some(vec![source("a", 100, 0, vec![1; 512])]));
        s.tick(now + Duration::from_millis(10), |_| {
            Some(vec![source("b", 100, 0, vec![2; 512])])
        });
        assert!(s.active.is_none());
        assert_eq!(log.lock().unwrap().len(), 4);
    }
}
