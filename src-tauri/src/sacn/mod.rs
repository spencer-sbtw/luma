//! Opt-in, receive-only unicast sampler. Dropping the receiver closes its socket.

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
}

struct Sampler {
    streams: Streams,
    last_poll: Instant,
    discarding: bool,
}

fn validate(address: &str, universes: &[u16]) -> io::Result<Ipv4Addr> {
    let ip = address.parse::<Ipv4Addr>().map_err(io::Error::other)?;
    if !(1..=223).contains(&ip.octets()[0])
        || !(1..=16).contains(&universes.len())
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
    pub fn bind(address: &str, universes: &[u16]) -> io::Result<Self> {
        let ip = validate(address, universes)?;
        let socket = UdpSocket::bind((ip, 5568))?;
        socket.set_nonblocking(true)?;
        Ok(Self {
            socket,
            sampler: Sampler::new(universes, Instant::now()),
        })
    }

    pub fn poll(&mut self) -> io::Result<Vec<Sample>> {
        self.sampler.poll(Instant::now(), |buf| {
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

    fn poll(
        &mut self,
        now: Instant,
        mut read: impl FnMut(&mut [u8]) -> io::Result<usize>,
    ) -> io::Result<Vec<Sample>> {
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
                    break;
                }
                // Winsock reports oversized UDP datagrams as WSAEMSGSIZE.
                #[cfg(windows)]
                Err(e) if e.raw_os_error() == Some(10040) => {}
                Err(e) if e.kind() == ErrorKind::Interrupted => {}
                Err(e) => return Err(e),
            }
        }
        Ok(self.streams.samples(now))
    }
}
