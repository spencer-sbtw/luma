use super::{Output, Scene, Snapshot};
use std::{collections::BTreeMap, io, time::Instant};

pub(super) trait Sender: Send {
    fn send(&mut self, u: u16, slots: &[u8], end: bool) -> io::Result<()>;
}
impl Sender for Output {
    fn send(&mut self, u: u16, slots: &[u8], end: bool) -> io::Result<()> {
        self.send(u, slots, end)
    }
}

pub(super) struct Player {
    pub id: u32,
    pub paused: bool,
    pub duration: u64,
    pub received: usize,
    start: Instant,
    offset: u64,
    repeat: bool,
    sender: Box<dyn Sender>,
    last: BTreeMap<u16, Vec<u8>>,
}

impl Player {
    pub fn new(
        scene: &Scene,
        start: Instant,
        offset: u64,
        repeat: bool,
        sender: Box<dyn Sender>,
    ) -> Self {
        Self {
            id: scene.id,
            paused: false,
            duration: scene.duration_ms,
            received: scene.received,
            start,
            offset,
            repeat,
            sender,
            last: BTreeMap::new(),
        }
    }
    pub fn position(&self, now: Instant) -> u64 {
        let ms = self.offset
            + if self.paused {
                0
            } else {
                now.saturating_duration_since(self.start).as_millis() as u64
            };
        if self.repeat {
            ms % self.duration
        } else {
            ms
        }
    }
    pub fn pause(&mut self, paused: bool, now: Instant) {
        self.offset = self.position(now);
        self.start = now;
        self.paused = paused;
    }
    pub fn tick(&mut self, scene: &Scene, now: Instant) -> io::Result<bool> {
        let ms = self.position(now);
        if ms >= self.duration {
            return Ok(false);
        }
        let index = scene.frames.partition_point(|(time, _)| *time <= ms);
        let frame = if index == 0 {
            &[][..]
        } else {
            scene.frames[index - 1].1.as_slice()
        };
        let mut previous = std::mem::take(&mut self.last);
        for (u, slots) in frame {
            previous.remove(u);
            self.last.insert(*u, slots.clone());
        }
        self.end_streams(previous.into_iter().collect())?;
        for (u, slots) in frame {
            self.sender.send(*u, slots, false)?;
        }
        Ok(true)
    }
    fn end_streams(&mut self, streams: Snapshot) -> io::Result<()> {
        let mut result = Ok(());
        for _ in 0..3 {
            for (u, slots) in &streams {
                if let Err(err) = self.sender.send(*u, slots, true) {
                    result = Err(err);
                }
            }
        }
        result
    }
    pub fn terminate(&mut self) -> io::Result<()> {
        let last = std::mem::take(&mut self.last);
        self.end_streams(last.into_iter().collect())
    }
}
impl Drop for Player {
    fn drop(&mut self) {
        let _ = self.terminate();
    }
}
