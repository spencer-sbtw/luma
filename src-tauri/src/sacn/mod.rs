//! Bounded sACN receiver and explicit playback transport.
mod output;
pub use output::Output;

mod packet;
mod streams;
#[cfg(test)]
mod tests;

use std::io::{self, ErrorKind};
use std::net::{Ipv4Addr, UdpSocket};
use std::time::Instant;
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
    multicast: bool,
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
    pub fn subscribe(&mut self, address: &str, universes: &[u16]) -> io::Result<()> {
        let ip = validate(address, universes)?;
        if self.socket.local_addr()?.ip() != ip {
            return Err(ErrorKind::AddrInUse.into());
        }
        self.preview = universes.to_vec();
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
            multicast: false,
            sampler: Sampler::new(universes, Instant::now()),
        })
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
        if multicast {
            for u in range.clone() {
                if let Err(err) = self
                    .socket
                    .join_multicast_v4(&output::group(u), &Ipv4Addr::UNSPECIFIED)
                {
                    for prior in first..u {
                        let _ = self
                            .socket
                            .leave_multicast_v4(&output::group(prior), &Ipv4Addr::UNSPECIFIED);
                    }
                    return Err(err);
                }
            }
        }
        self.recording = range;
        self.multicast = multicast;
        self.refresh();
        Ok(())
    }

    pub(crate) fn end_capture(&mut self) {
        if self.multicast {
            for u in self.recording.clone() {
                let _ = self
                    .socket
                    .leave_multicast_v4(&output::group(u), &Ipv4Addr::UNSPECIFIED);
            }
        }
        self.recording = 0..0;
        self.multicast = false;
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

    pub(crate) fn drain(&mut self) -> io::Result<bool> {
        self.sampler.drain(Instant::now(), |buf| {
            self.socket.recv_from(buf).map(|(n, _)| n)
        })
    }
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
        self.drain(now, read)?;
        Ok(self.streams.samples(now))
    }

    fn drain(
        &mut self,
        now: Instant,
        mut read: impl FnMut(&mut [u8]) -> io::Result<usize>,
    ) -> io::Result<bool> {
        // After suspension, queued datagrams have unknown arrival times.
        self.discarding |= now.duration_since(self.last_poll) >= LOSS;
        self.last_poll = now;
        let mut buf = [0; 639]; // one byte beyond the largest supported packet
        for _ in 0..128 {
            match read(&mut buf) {
                Ok(n) if !self.discarding => self.streams.receive(&buf[..n], now),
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
