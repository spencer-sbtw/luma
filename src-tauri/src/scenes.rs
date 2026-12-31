//! Project scene library. One monotonic clock drives both capture and recall.
use crate::{monitor::Monitor, sacn::Output};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::BTreeSet,
    sync::{Arc, Mutex},
    thread,
    time::{Duration, Instant},
};

mod archive;
pub(crate) use archive::{SceneLibrary, ENTRY as SCENE_ENTRY, MAX_BYTES as MAX_SCENE_BYTES};
mod playback;
use playback::{Player, Sender};
#[cfg(test)]
mod tests;

const FPS: usize = 30;
const BUDGET: usize = 384 * 1024 * 1024;
type Snapshot = Vec<(u16, Vec<u8>)>;

#[derive(Deserialize)]
#[serde(
    tag = "op",
    rename_all = "lowercase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Action {
    Status,
    Stop,
    Pause,
    Resume {
        id: u32,
        destination: String,
        priority: u8,
        #[serde(default)]
        output_interface: String,
    },
    Disarm,
    Record {
        name: String,
        first: u16,
        count: u16,
        seconds: u16,
        multicast: bool,
    },
    Play {
        id: u32,
        destination: String,
        priority: u8,
        #[serde(default)]
        output_interface: String,
        offset_ms: u64,
        #[serde(rename = "loop")]
        repeat: bool,
    },
    Delete {
        id: u32,
    },
    Arm {
        destination: String,
        priority: u8,
        #[serde(default)]
        output_interface: String,
    },
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Scene {
    id: u32,
    name: String,
    first: u16,
    count: u16,
    duration_ms: u64,
    received: usize,
    #[serde(skip)]
    frames: Arc<Vec<(u64, Snapshot)>>,
}

struct Recording {
    start: Instant,
    scene: Scene,
    seen: BTreeSet<u16>,
}

#[derive(Default)]
struct Engine {
    scenes: Vec<Scene>,
    serial: u32,
    revision: u64,
    saved_revision: u64,
    recording: Option<Recording>,
    player: Option<Player>,
    armed: Option<(String, u8, String)>,
    error: Option<&'static str>,
}

#[derive(Clone)]
pub struct Scenes {
    inner: Arc<Mutex<Engine>>,
    monitor: Arc<Monitor>,
}

impl Scenes {
    pub fn new(monitor: Arc<Monitor>) -> Self {
        let service = Self {
            inner: Arc::default(),
            monitor: monitor.clone(),
        };
        let weak = Arc::downgrade(&service.inner);
        thread::spawn(move || {
            let mut next = Instant::now();
            while let Some(inner) = weak.upgrade() {
                let Ok(mut engine) = inner.lock() else { break };
                let now = Instant::now();
                engine.tick(now, &*monitor);
                drop(engine);
                next += Duration::from_nanos(1_000_000_000 / FPS as u64);
                if next < Instant::now() {
                    next = Instant::now();
                }
                thread::sleep(next.saturating_duration_since(Instant::now()));
            }
        });
        service
    }

    pub(crate) fn snapshot_library(&self) -> Result<(SceneLibrary, u64), &'static str> {
        let engine = self
            .inner
            .lock()
            .map_err(|_| "Scene service unavailable.")?;
        if engine.recording.is_some() {
            return Err("Stop scene recording before saving the project.");
        }
        Ok((SceneLibrary(engine.scenes.clone()), engine.revision))
    }

    pub(crate) fn mark_saved(&self, revision: u64) {
        if let Ok(mut engine) = self.inner.lock() {
            if engine.revision == revision {
                engine.saved_revision = revision;
            }
        }
    }

    pub(crate) fn replace_library(&self, library: SceneLibrary) -> Result<(), &'static str> {
        self.replace_library_checked(library, true)
    }

    pub(crate) fn replace_library_checked(
        &self,
        library: SceneLibrary,
        allow_discard: bool,
    ) -> Result<(), &'static str> {
        let mut engine = self
            .inner
            .lock()
            .map_err(|_| "Scene service unavailable.")?;
        if engine.recording.is_some() || engine.player.is_some() {
            return Err("Stop scene recording or playback before opening another project.");
        }
        if !allow_discard && engine.revision != engine.saved_revision {
            return Err("There are unsaved scene changes. Save or confirm discarding them before starting a new show.");
        }
        engine.armed = None;
        engine.error = None;
        engine.serial = library.0.iter().map(|s| s.id).max().unwrap_or(0);
        engine.scenes = library.0;
        engine.revision = engine.revision.wrapping_add(1);
        engine.saved_revision = engine.revision;
        Ok(())
    }

    pub fn run(&self, action: Action, desktop: bool) -> Result<Value, String> {
        let mut engine = self.inner.lock().map_err(|_| "Scene service unavailable")?;
        engine.execute(action, desktop, Instant::now(), &*self.monitor)?;
        Ok(engine.status(Instant::now()))
    }
}

trait Network {
    fn begin(&self, first: u16, count: u16, multicast: bool) -> Result<(), &'static str>;
    fn snapshot(&self) -> Snapshot;
    fn end(&self);
    fn output(
        &self,
        dest: &str,
        priority: u8,
        output_interface: &str,
    ) -> Result<Box<dyn Sender>, &'static str>;
}
impl Network for Monitor {
    fn begin(&self, first: u16, count: u16, multicast: bool) -> Result<(), &'static str> {
        self.capture(first, count, multicast)
    }
    fn snapshot(&self) -> Snapshot {
        self.snapshot()
    }
    fn end(&self) {
        self.end_capture();
    }
    fn output(
        &self,
        dest: &str,
        priority: u8,
        output_interface: &str,
    ) -> Result<Box<dyn Sender>, &'static str> {
        Output::new(dest, priority, output_interface)
            .map(|o| Box::new(o) as Box<dyn Sender>)
            .map_err(|_| "Invalid or unavailable sACN destination or output interface")
    }
}

impl Engine {
    fn status(&self, now: Instant) -> Value {
        let (phase, id, position, duration, received) = if let Some(r) = &self.recording {
            (
                "recording",
                Some(r.scene.id),
                now.duration_since(r.start).as_millis() as u64,
                r.scene.duration_ms,
                r.seen.len(),
            )
        } else if let Some(p) = &self.player {
            (
                if p.paused { "paused" } else { "playing" },
                Some(p.id),
                p.position(now),
                p.duration,
                p.received,
            )
        } else {
            ("idle", None, 0, 0, 0)
        };
        json!({"phase":phase,"activeId":id,"positionMs":position.min(duration),"durationMs":duration,"received":received,
            "scenes":self.scenes, "error":self.error, "unsaved":self.revision != self.saved_revision,
            "armed":self.armed.as_ref().map(|(destination,priority,output_interface)|json!({"destination":destination,"priority":priority,"outputInterface":output_interface}))})
    }

    fn execute(
        &mut self,
        action: Action,
        desktop: bool,
        now: Instant,
        net: &dyn Network,
    ) -> Result<(), &'static str> {
        use Action::*;
        let busy = self.recording.is_some() || self.player.is_some();
        match action {
            Status => return Ok(()),
            Stop | Disarm => {
                if matches!(action, Disarm) {
                    self.armed = None;
                }
                self.finish(now, net);
                return Ok(());
            }
            Pause => {
                let player = self.player.as_mut().ok_or("No active playback")?;
                player.pause(true, now);
            }
            Resume {
                id,
                destination,
                priority,
                output_interface,
            } => {
                let player = self.player.as_mut().ok_or("No active playback")?;
                if !player.paused
                    || player.id != id
                    || self.armed.as_ref() != Some(&(destination, priority, output_interface))
                {
                    return Err("Paused scene or output changed. Review before resuming.");
                }
                player.pause(false, now);
            }
            _ if busy => return Err("Stop the active scene first"),
            Arm {
                destination,
                priority,
                output_interface,
            } => {
                if !desktop {
                    return Err("Arm output in the desktop app");
                }
                if priority > 200
                    || destination.len() > 15
                    || output_interface.is_empty()
                    || output_interface.len() > 15
                {
                    return Err(
                        "Choose a valid priority, destination and local output IPv4 address",
                    );
                }
                net.output(&destination, priority, &output_interface)?;
                self.armed = Some((destination, priority, output_interface));
            }
            Delete { id } => {
                let index = self
                    .scenes
                    .iter()
                    .position(|s| s.id == id)
                    .ok_or("Unknown scene")?;
                self.scenes.remove(index);
                self.revision = self.revision.wrapping_add(1);
            }
            Record {
                name,
                first,
                count,
                seconds,
                multicast,
            } => {
                if name.trim().is_empty()
                    || name.len() > 128
                    || name.chars().any(char::is_control)
                    || !(1..=60).contains(&seconds)
                    || !(1..=512).contains(&count)
                    || first == 0
                    || u32::from(first) + u32::from(count) > 64000
                {
                    return Err("Check scene name, duration (1–60 seconds) and range (1–512 universes within 1–63999)");
                }
                let used = self
                    .scenes
                    .iter()
                    .map(|s| s.frames.len() * usize::from(s.count))
                    .sum::<usize>();
                let required = (usize::from(seconds) * FPS + 1) * usize::from(count);
                if self.scenes.len() >= 64 || (used + required) * 640 > BUDGET {
                    return Err(
                        "Scene memory limit reached. Shorten the recording or delete scenes.",
                    );
                }
                self.serial = self.serial.checked_add(1).ok_or("Scene ID limit reached")?;
                net.begin(first, count, multicast)?;
                self.recording = Some(Recording {
                    start: Instant::now().max(now),
                    seen: BTreeSet::new(),
                    scene: Scene {
                        id: self.serial,
                        name: name.trim().to_owned(),
                        first,
                        count,
                        received: 0,
                        duration_ms: u64::from(seconds) * 1000,
                        frames: Arc::default(),
                    },
                });
            }
            Play {
                id,
                offset_ms,
                repeat,
                destination,
                priority: expected,
                output_interface,
            } => {
                let (dest, priority, interface) = self
                    .armed
                    .as_ref()
                    .ok_or("Arm output on the desktop before recall")?;
                if *dest != destination || *priority != expected || *interface != output_interface {
                    return Err("Armed output changed. Review the target again.");
                }
                let scene = self
                    .scenes
                    .iter()
                    .find(|s| s.id == id)
                    .ok_or("Unknown scene")?;
                if offset_ms >= scene.duration_ms {
                    return Err("Playback offset exceeds scene duration");
                }
                self.player = Some(Player::new(
                    scene,
                    now,
                    offset_ms,
                    repeat,
                    net.output(dest, *priority, interface)?,
                ));
            }
        }
        self.error = None;
        Ok(())
    }

    fn finish(&mut self, now: Instant, net: &dyn Network) {
        if let Some(mut r) = self.recording.take() {
            net.end();
            if r.seen.is_empty() {
                self.error =
                    Some("No fresh sACN data received. Check range, interface and source.");
            } else {
                r.scene.received = r.seen.len();
                r.scene.duration_ms = r
                    .scene
                    .duration_ms
                    .min(now.saturating_duration_since(r.start).as_millis() as u64)
                    .max(1);
                self.scenes.push(r.scene);
                self.revision = self.revision.wrapping_add(1);
            }
        }
        if let Some(mut player) = self.player.take() {
            if player.terminate().is_err() {
                self.error = Some("Stream termination failed");
                self.armed = None;
            }
        }
    }

    fn tick(&mut self, now: Instant, net: &dyn Network) {
        if let Some(r) = &mut self.recording {
            let ms = now.saturating_duration_since(r.start).as_millis() as u64;
            if ms >= r.scene.duration_ms {
                self.finish(now, net);
                return;
            }
            if r.scene.frames.len() as u64 <= ms * FPS as u64 / 1000 {
                let frame = net.snapshot();
                r.seen.extend(frame.iter().map(|(u, _)| *u));
                let timestamp = if r.scene.frames.is_empty() { 0 } else { ms };
                Arc::make_mut(&mut r.scene.frames).push((timestamp, frame));
            }
        }
        if let Some(player) = &mut self.player {
            let Some(scene) = self.scenes.iter().find(|s| s.id == player.id) else {
                self.finish(now, net);
                return;
            };
            match player.tick(scene, now) {
                Ok(true) => (),
                Ok(false) => self.finish(now, net),
                Err(_) => {
                    self.finish(now, net);
                    self.error = Some("sACN transmit failed. Output disarmed.");
                    self.armed = None;
                }
            }
        }
    }
}
