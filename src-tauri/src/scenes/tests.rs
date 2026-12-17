use super::*;
use std::sync::atomic::{AtomicUsize, Ordering};

#[derive(Default, Clone)]
struct Fake {
    data: Arc<AtomicUsize>,
    ends: Arc<AtomicUsize>,
    level: Arc<AtomicUsize>,
}
impl Sender for Fake {
    fn send(&mut self, u: u16, slots: &[u8], end: bool) -> std::io::Result<()> {
        assert!((1..=300).contains(&u));
        assert_eq!(slots.len(), 512);
        if end {
            self.ends.fetch_add(1, Ordering::Relaxed);
        } else {
            self.data.fetch_add(1, Ordering::Relaxed);
            self.level.store(slots[0].into(), Ordering::Relaxed);
        }
        Ok(())
    }
}
impl Network for Fake {
    fn begin(&self, _: u16, _: u16, _: bool) -> Result<(), &'static str> {
        Ok(())
    }
    fn end(&self) {}
    fn snapshot(&self) -> Snapshot {
        (1..=300)
            .map(|u| (u, vec![self.level.load(Ordering::Relaxed) as u8; 512]))
            .collect()
    }
    fn output(&self, _: &str, _: u8) -> Result<Box<dyn Sender>, &'static str> {
        Ok(Box::new(self.clone()))
    }
}

fn record() -> Action {
    Action::Record {
        name: "Test".into(),
        first: 1,
        count: 300,
        seconds: 3,
        multicast: false,
    }
}
fn arm() -> Action {
    Action::Arm {
        destination: "multicast".into(),
        priority: 110,
    }
}
fn play() -> Action {
    Action::Play {
        id: 1,
        offset_ms: 0,
        repeat: true,
        destination: "multicast".into(),
        priority: 110,
    }
}

#[test]
fn records_and_replays_300_full_universes_on_a_simulated_clock() {
    let mut engine = Engine::default();
    let net = Fake::default();
    engine
        .execute(record(), false, Instant::now(), &net)
        .unwrap();
    let start = engine.recording.as_ref().unwrap().start;
    let at = |ms| start + Duration::from_millis(ms);
    for i in 0..90 {
        net.level.store(i, Ordering::Relaxed);
        engine.tick(at((i as u64 * 1000).div_ceil(30).max(12)), &net);
    }
    engine.tick(at(3000), &net);
    assert_eq!(engine.scenes[0].frames.len(), 90);
    assert_eq!(engine.scenes[0].received, 300);
    assert!(engine.execute(play(), false, at(3000), &net).is_err());
    assert!(engine.execute(arm(), false, at(3000), &net).is_err());
    engine.execute(arm(), true, at(3000), &net).unwrap();
    assert_eq!(net.data.load(Ordering::Relaxed), 0);
    engine.execute(play(), false, at(3000), &net).unwrap();
    engine.tick(at(4000), &net);
    assert_eq!(net.level.load(Ordering::Relaxed), 30);
    engine
        .execute(Action::Pause, false, at(4000), &net)
        .unwrap();
    engine.tick(at(5000), &net);
    assert_eq!(net.level.load(Ordering::Relaxed), 30);
    let resume = |priority| Action::Resume {
        id: 1,
        destination: "multicast".into(),
        priority,
    };
    assert!(engine.execute(resume(100), false, at(5000), &net).is_err());
    engine.execute(resume(110), false, at(5000), &net).unwrap();
    engine.tick(at(7000), &net);
    assert_eq!(net.level.load(Ordering::Relaxed), 0);
    assert_eq!(net.ends.load(Ordering::Relaxed), 0);
    engine.tick(at(7500), &net);
    assert_eq!(net.level.load(Ordering::Relaxed), 15);
    engine
        .execute(Action::Disarm, false, at(7600), &net)
        .unwrap();
    assert_eq!(net.ends.load(Ordering::Relaxed), 900);
    assert_eq!(net.data.load(Ordering::Relaxed), 1200);
    assert!(engine.armed.is_none());
}

#[test]
fn rejects_invalid_requests_and_discards_empty_recordings() {
    let mut engine = Engine::default();
    let net = Fake::default();
    let now = Instant::now();
    for action in [
        Action::Arm {
            destination: "multicast".into(),
            priority: 201,
        },
        Action::Record {
            name: "Test".into(),
            first: 63999,
            count: 2,
            seconds: 1,
            multicast: false,
        },
        Action::Record {
            name: "Test".into(),
            first: 1,
            count: 512,
            seconds: 60,
            multicast: false,
        },
    ] {
        assert!(engine.execute(action, true, now, &net).is_err());
    }
    assert!(serde_json::from_value::<Action>(
        json!({"op":"play","id":1,"offsetMs":0,"loop":false})
    )
    .is_err());
    engine.execute(record(), false, now, &net).unwrap();
    engine.execute(Action::Stop, false, now, &net).unwrap();
    assert!(engine.scenes.is_empty());
    assert!(engine.error.is_some());
}
