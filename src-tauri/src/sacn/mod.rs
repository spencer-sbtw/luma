//! Bounded sACN receiver and explicit playback transport.
mod output;
pub use output::Output;

mod packet;
mod streams;
#[cfg(test)]
mod tests;

use std::collections::BTreeSet;
use std::io::{self, ErrorKind};
use std::net::{IpAddr, Ipv4Addr, UdpSocket};
use std::time::Instant;
pub use streams::SourceSample;
use streams::{Streams, LOSS};

pub struct Sample {
    pub universe: u16,
    pub slots: Vec<u8>,
    /// Time since the last accepted data, including stale samples.
    pub age_ms: u32,
}

pub struct Receiver {
    socket: UdpSocket,
    sampler: Sampler,
    preview: Vec<u16>,
    recording: std::ops::Range<u16>,
    preview_multicast: bool,
    recording_multicast: bool,
    groups: BTreeSet<u16>,
}

struct Sampler {
    streams: Streams,
    last_poll: Instant,
    discarding: bool,
}

fn validate(address: &str, universes: &[u16]) -> io::Result<Ipv4Addr> {
    let ip = address.parse::<Ipv4Addr>().map_err(io::Error::other)?;
    if (!ip.is_unspecified() && !(1..=223).contains(&ip.octets()[0]))
        || universes.len() > 16
        || universes
            .iter()
            .enumerate()
            .any(|(i, u)| !(1..=63999).contains(u) || universes[..i].contains(u))
    {
        return Err(ErrorKind::InvalidInput.into());
    }
    Ok(ip)
}

impl Receiver {
    pub fn subscribe(
        &mut self,
        address: &str,
        universes: &[u16],
        multicast: bool,
    ) -> io::Result<()> {
        let ip = validate(address, universes)?;
        if self.socket.local_addr()?.ip() != ip {
            return Err(ErrorKind::AddrInUse.into());
        }
        self.update_groups(
            universes,
            multicast,
            self.recording.clone(),
            self.recording_multicast,
        )?;
        self.preview = universes.to_vec();
        self.preview_multicast = multicast;
        self.refresh();
        Ok(())
    }

    pub fn bind(address: &str, universes: &[u16]) -> io::Result<Self> {
        let ip = validate(address, universes)?;
        let socket = UdpSocket::bind((ip, 5568))?;
        socket.set_nonblocking(true)?;
        // Platforms with lower socket buffer ceilings can still receive.
        let _ = socket2::SockRef::from(&socket).set_recv_buffer_size(4 * 1024 * 1024);
        Ok(Self {
            socket,
            preview: universes.to_vec(),
            recording: 0..0,
            preview_multicast: false,
            recording_multicast: false,
            groups: BTreeSet::new(),
            sampler: Sampler::new(universes, Instant::now()),
        })
    }

    fn update_groups(
        &mut self,
        preview: &[u16],
        preview_multicast: bool,
        recording: std::ops::Range<u16>,
        recording_multicast: bool,
    ) -> io::Result<()> {
        let mut desired = BTreeSet::new();
        if preview_multicast {
            desired.extend(preview.iter().copied());
        }
        if recording_multicast {
            desired.extend(recording);
        }
        let socket = &self.socket;
        let interface = Ipv4Addr::UNSPECIFIED;
        sync_groups(&mut self.groups, &desired, |u, join| {
            if join {
                socket.join_multicast_v4(&output::group(u), &interface)
            } else {
                socket.leave_multicast_v4(&output::group(u), &interface)
            }
        })
    }

    pub(crate) fn end_preview(&mut self) {
        let _ = self.update_groups(&[], false, self.recording.clone(), self.recording_multicast);
        self.preview.clear();
        self.preview_multicast = false;
        self.refresh();
    }

    fn refresh(&mut self) {
        let mut all = self.preview.clone();
        all.extend(self.recording.clone());
        self.sampler.streams.subscribe(&all);
    }

    pub(crate) fn capturing(&self) -> bool {
        !self.recording.is_empty()
    }

    pub(crate) fn capture(&mut self, first: u16, count: u16, multicast: bool) -> io::Result<()> {
        if self.capturing()
            || first == 0
            || !(1..=512).contains(&count)
            || u32::from(first) + u32::from(count) > 64000
        {
            return Err(ErrorKind::InvalidInput.into());
        }
        let range = first..first + count;
        self.update_groups(
            &self.preview.clone(),
            self.preview_multicast,
            range.clone(),
            multicast,
        )?;
        self.recording = range;
        self.recording_multicast = multicast;
        self.refresh();
        Ok(())
    }

    pub(crate) fn end_capture(&mut self) {
        let _ = self.update_groups(&self.preview.clone(), self.preview_multicast, 0..0, false);
        self.recording = 0..0;
        self.recording_multicast = false;
        self.refresh();
    }

    pub(crate) fn snapshot(&self) -> Vec<(u16, Vec<u8>)> {
        self.sampler
            .streams
            .snapshot(self.recording.clone(), Instant::now())
    }

    pub(crate) fn preview(&self) -> Vec<Sample> {
        self.sampler
            .streams
            .filtered(Instant::now(), |u| self.preview.contains(&u))
    }

    pub(crate) fn sources(&self, universe: u16) -> Vec<SourceSample> {
        if !self.preview.contains(&universe) {
            return Vec::new();
        }
        self.sampler.streams.sources(universe, Instant::now())
    }

    pub(crate) fn drain(&mut self) -> io::Result<bool> {
        self.sampler.drain(Instant::now(), |buf| {
            self.socket
                .recv_from(buf)
                .map(|(n, from)| (n, Some(from.ip())))
        })
    }
}
// Join before leaving so a failed change does not break an active recording.
fn sync_groups(
    active: &mut BTreeSet<u16>,
    desired: &BTreeSet<u16>,
    mut change: impl FnMut(u16, bool) -> io::Result<()>,
) -> io::Result<()> {
    let mut joined = Vec::new();
    for universe in desired.difference(active).copied().collect::<Vec<_>>() {
        if let Err(error) = change(universe, true) {
            for added in joined {
                if change(added, false).is_ok() {
                    active.remove(&added);
                }
            }
            return Err(error);
        }
        active.insert(universe);
        joined.push(universe);
    }
    for universe in active.difference(desired).copied().collect::<Vec<_>>() {
        if change(universe, false).is_ok() {
            active.remove(&universe);
        }
    }
    Ok(())
}

impl Sampler {
    fn new(universes: &[u16], now: Instant) -> Self {
        Self {
            streams: Streams::new(universes),
            last_poll: now,
            discarding: false,
        }
    }

    #[cfg(test)]
    fn poll(
        &mut self,
        now: Instant,
        read: impl FnMut(&mut [u8]) -> io::Result<usize>,
    ) -> io::Result<Vec<Sample>> {
        let mut read = read;
        self.drain(now, |buf| read(buf).map(|n| (n, None)))?;
        Ok(self.streams.samples(now))
    }

    fn drain(
        &mut self,
        now: Instant,
        mut read: impl FnMut(&mut [u8]) -> io::Result<(usize, Option<IpAddr>)>,
    ) -> io::Result<bool> {
        // After suspension, queued datagrams have unknown arrival times.
        self.discarding |= now.duration_since(self.last_poll) >= LOSS;
        self.last_poll = now;
        let mut buf = [0; 639]; // one byte beyond the largest supported packet
        for _ in 0..128 {
            match read(&mut buf) {
                Ok((n, from)) if !self.discarding => {
                    self.streams.receive_from(&buf[..n], now, from)
                }
                Ok(_) => {}
                Err(e) if e.kind() == ErrorKind::WouldBlock => {
                    self.discarding = false;
                    return Ok(false);
                }
                // Winsock reports oversized UDP datagrams as WSAEMSGSIZE.
                #[cfg(windows)]
                Err(e) if e.raw_os_error() == Some(10040) => {}
                Err(e) if e.kind() == ErrorKind::Interrupted => {}
                Err(e) => return Err(e),
            }
        }
        Ok(true)
    }
}
