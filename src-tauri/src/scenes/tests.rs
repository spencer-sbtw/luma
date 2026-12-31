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
    fn output(
        &self,
        _: &str,
        _: u8,
        output_interface: &str,
    ) -> Result<Box<dyn Sender>, &'static str> {
        if output_interface != "127.0.0.1" {
            return Err("Wrong fake output interface");
        }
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
        output_interface: "127.0.0.1".into(),
        priority: 110,
    }
}
fn play() -> Action {
    Action::Play {
        id: 1,
        offset_ms: 0,
        repeat: true,
        destination: "multicast".into(),
        output_interface: "127.0.0.1".into(),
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
    assert_eq!(
        engine.status(at(3000))["armed"]["outputInterface"],
        "127.0.0.1"
    );
    let mut wrong = play();
    if let Action::Play {
        output_interface, ..
    } = &mut wrong
    {
        *output_interface = "127.0.0.2".into();
    }
    assert!(engine.execute(wrong, true, at(3000), &net).is_err());
    assert!(engine.player.is_none());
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
        output_interface: "127.0.0.1".into(),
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
            output_interface: "127.0.0.1".into(),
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

#[test]
fn project_round_trip_preserves_completed_take_and_never_restores_output() {
    use crate::persistence::{ProjectStore, ProjectV1};
    let project: ProjectV1 = serde_json::from_value(json!({
        "schemaVersion": 1, "id": "00000000-0000-4000-8000-000000000001", "name": "Offline test",
        "pdfAssets": [], "pages": [], "fixtureTypes": [], "fixtures": [],
        "devices": [], "placements": [], "associations": []
    }))
    .unwrap();
    let dir = std::env::temp_dir().join(format!(
        "luma-scenes-{}-{:?}",
        std::process::id(),
        thread::current().id()
    ));
    std::fs::create_dir(&dir).unwrap();
    let saved = dir.join("venue.luma");
    let export = dir.join("export.luma");
    let corrupt = dir.join("corrupt.luma");
    let old = dir.join("legacy.luma");
    ProjectStore::default()
        .save_to(&old, &project, true)
        .unwrap();
    let net = Fake::default();
    let scenes = Scenes {
        inner: Arc::default(),
        monitor: Arc::default(),
    };
    let store = ProjectStore::default().with_scenes(scenes.clone());
    let expected;
    {
        let mut engine = scenes.inner.lock().unwrap();
        engine
            .execute(record(), true, Instant::now(), &net)
            .unwrap();
        let start = engine.recording.as_ref().unwrap().start;
        engine.tick(start, &net);
        net.level.store(42, Ordering::Relaxed);
        engine.tick(start + Duration::from_millis(34), &net);
        engine.finish(start + Duration::from_millis(70), &net);
        expected = engine.scenes[0].frames.clone();
    }
    store.save_to(&export, &project, false).unwrap();
    assert_eq!(scenes.run(Action::Status, true).unwrap()["unsaved"], true);
    store.save_to(&saved, &project, true).unwrap();
    assert_eq!(scenes.run(Action::Status, true).unwrap()["unsaved"], false);
    {
        let mut engine = scenes.inner.lock().unwrap();
        engine.execute(arm(), true, Instant::now(), &net).unwrap();
        engine
            .execute(Action::Delete { id: 1 }, true, Instant::now(), &net)
            .unwrap();
    }
    assert_eq!(store.open(&saved).unwrap(), project);
    let state = scenes.run(Action::Status, true).unwrap();
    assert_eq!(state["scenes"][0]["name"], "Test");
    assert_eq!(state["unsaved"], false);
    assert!(state["armed"].is_null());
    assert_eq!(state["phase"], "idle");
    assert_eq!(scenes.inner.lock().unwrap().scenes[0].frames, expected);
    assert_eq!(net.data.load(Ordering::Relaxed), 0);

    let mut damaged = std::fs::read(&saved).unwrap();
    let magic = damaged
        .windows(8)
        .position(|window| window == b"LUMASC\x01\0")
        .unwrap();
    damaged[magic] ^= 1;
    std::fs::write(&corrupt, damaged).unwrap();
    assert!(store.open(&corrupt).is_err());
    assert_eq!(store.current_path().unwrap(), Some(saved.clone()));
    assert_eq!(scenes.inner.lock().unwrap().scenes[0].frames, expected);
    store.open(&old).unwrap();
    assert!(scenes.snapshot_library().unwrap().0.is_empty());
    store.open(&export).unwrap();
    assert_eq!(scenes.inner.lock().unwrap().scenes[0].frames, expected);

    {
        let mut engine = scenes.inner.lock().unwrap();
        engine.execute(arm(), true, Instant::now(), &net).unwrap();
    }
    store.new_show(false).unwrap();
    let state = scenes.run(Action::Status, true).unwrap();
    assert!(state["armed"].is_null());
    assert_eq!(state["scenes"], json!([]));
    assert_eq!(state["unsaved"], false);
    assert!(store.current_path().unwrap().is_none());
    store.open(&saved).unwrap();
    {
        let mut engine = scenes.inner.lock().unwrap();
        engine
            .execute(record(), true, Instant::now(), &net)
            .unwrap();
    }
    assert!(store.new_show(true).is_err());
    assert_eq!(store.current_path().unwrap(), Some(saved.clone()));
    {
        let mut engine = scenes.inner.lock().unwrap();
        let start = engine.recording.as_ref().unwrap().start;
        engine.tick(start, &net);
        engine.finish(start + Duration::from_millis(70), &net);
    }
    assert!(store.new_show(false).is_err());
    store.new_show(true).unwrap();
    assert!(scenes.snapshot_library().unwrap().0.is_empty());
    assert_eq!(store.open(&saved).unwrap(), project);
    assert_eq!(scenes.inner.lock().unwrap().scenes[0].frames, expected);

    for path in [saved, export, corrupt, old] {
        std::fs::remove_file(path).unwrap();
    }
    std::fs::remove_dir(dir).unwrap();
}
