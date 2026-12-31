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
use streams::{Outcome, Streams, LOSS};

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
    recording_since: Option<Instant>,
    groups: BTreeSet<u16>,
    interface: Ipv4Addr,
}

struct Sampler {
    streams: Streams,
    last_poll: Instant,
    discarding: bool,
    diagnostics: ReceiveDiagnostics,
}

pub const MAX_PREVIEW_UNIVERSES: usize = 512;

fn validate(address: &str, universes: &[u16]) -> io::Result<Ipv4Addr> {
    let ip = address.parse::<Ipv4Addr>().map_err(io::Error::other)?;
    if (!ip.is_unspecified() && !(1..=223).contains(&ip.octets()[0]))
        || universes.len() > MAX_PREVIEW_UNIVERSES
        || universes
            .iter()
            .enumerate()
            .any(|(i, u)| !(1..=63999).contains(u) || universes[..i].contains(u))
    {
        return Err(ErrorKind::InvalidInput.into());
    }
    Ok(ip)
}

/// Local counters only; no packet contents or unbounded history.
#[derive(Clone, Default, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReceiveDiagnostics {
    interface: String,
    groups: Vec<u16>,
    total: u32,
    loopback: u32,
    accepted: u32,
    preview: u32,
    synchronized: u32,
    non_dmx: u32,
    invalid: u32,
    unsubscribed: u32,
    stale_or_duplicate: u32,
}
fn inc(n: &mut u32) {
    *n = n.saturating_add(1);
}
impl ReceiveDiagnostics {
    fn outcome(&mut self, outcome: Outcome) {
        use packet::Rejection::*;
        inc(match outcome {
            Outcome::Accepted => &mut self.accepted,
            Outcome::Rejected(Invalid) => &mut self.invalid,
            Outcome::Rejected(Preview) => &mut self.preview,
            Outcome::Rejected(Synchronized) => &mut self.synchronized,
            Outcome::Rejected(NonDmx) => &mut self.non_dmx,
            Outcome::Unsubscribed => &mut self.unsubscribed,
            Outcome::Ignored => &mut self.stale_or_duplicate,
        });
    }
}

impl Receiver {
    pub(crate) fn interface(&self) -> Ipv4Addr {
        self.interface
    }
    pub(crate) fn diagnostics(&self) -> ReceiveDiagnostics {
        let mut info = self.sampler.diagnostics.clone();
        info.interface = self.interface.to_string();
        info.groups = self.groups.iter().copied().collect();
        info
    }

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
        Self::bind_on(address, universes, Ipv4Addr::UNSPECIFIED)
    }

    pub(crate) fn bind_on(
        address: &str,
        universes: &[u16],
        interface: Ipv4Addr,
    ) -> io::Result<Self> {
        let ip = validate(address, universes)?;
        let socket = UdpSocket::bind((ip, 5568))?;
        Self::from_socket(socket, universes, interface)
    }

    fn from_socket(socket: UdpSocket, universes: &[u16], interface: Ipv4Addr) -> io::Result<Self> {
        socket.set_nonblocking(true)?;
        // Platforms with lower socket buffer ceilings can still receive.
        let _ = socket2::SockRef::from(&socket).set_recv_buffer_size(4 * 1024 * 1024);
        Ok(Self {
            socket,
            preview: universes.to_vec(),
            recording: 0..0,
            preview_multicast: false,
            recording_multicast: false,
            recording_since: None,
            groups: BTreeSet::new(),
            interface,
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
        let interface = self.interface;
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
        self.recording_since = Some(Instant::now());
        self.refresh();
        Ok(())
    }

    pub(crate) fn end_capture(&mut self) {
        let _ = self.update_groups(&self.preview.clone(), self.preview_multicast, 0..0, false);
        self.recording = 0..0;
        self.recording_multicast = false;
        self.recording_since = None;
        self.refresh();
    }

    pub(crate) fn snapshot(&self) -> Vec<(u16, Vec<u8>)> {
        self.sampler.streams.snapshot_since(
            self.recording.clone(),
            Instant::now(),
            self.recording_since,
        )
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
            diagnostics: ReceiveDiagnostics::default(),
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
                Ok((n, from)) => {
                    inc(&mut self.diagnostics.total);
                    if from.is_some_and(|ip| ip.is_loopback()) {
                        inc(&mut self.diagnostics.loopback);
                    }
                    if self.discarding {
                        inc(&mut self.diagnostics.stale_or_duplicate);
                    } else {
                        self.diagnostics
                            .outcome(self.streams.receive_from(&buf[..n], now, from));
                    }
                }
                Err(e) if e.kind() == ErrorKind::WouldBlock => {
                    self.discarding = false;
                    return Ok(false);
                }
                // Winsock reports oversized UDP datagrams as WSAEMSGSIZE.
                #[cfg(windows)]
                Err(e) if e.raw_os_error() == Some(10040) => {
                    inc(&mut self.diagnostics.total);
                    inc(&mut self.diagnostics.invalid);
                }
                Err(e) if e.kind() == ErrorKind::Interrupted => {}
                Err(e) => return Err(e),
            }
        }
        Ok(true)
    }
}
