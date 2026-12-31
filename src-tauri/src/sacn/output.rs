//! ANSI E1.31-2018 data packets (Table 4-1), no synchronization or discovery.
//! https://tsp.esta.org/tsp/documents/docs/ANSI_E1-31-2018.pdf
use std::collections::BTreeMap;
use std::io::{self, ErrorKind};
use std::net::{Ipv4Addr, UdpSocket};

pub(super) fn group(universe: u16) -> Ipv4Addr {
    let [high, low] = universe.to_be_bytes();
    Ipv4Addr::new(239, 255, high, low)
}

fn destination_ip(destination: &str) -> io::Result<Option<Ipv4Addr>> {
    if destination == "multicast" {
        return Ok(None);
    }
    let addr: Ipv4Addr = destination.parse().map_err(|_| ErrorKind::InvalidInput)?;
    if !(1..=223).contains(&addr.octets()[0]) || addr.octets()[3] == 255 {
        return Err(ErrorKind::InvalidInput.into());
    }
    Ok(Some(addr))
}

pub struct Output {
    socket: UdpSocket,
    destination: Option<Ipv4Addr>,
    cid: [u8; 16],
    priority: u8,
    sequences: BTreeMap<u16, u8>,
}

impl Output {
    pub fn new(destination: &str, priority: u8, output_interface: &str) -> io::Result<Self> {
        let destination = destination_ip(destination)?;
        if priority > 200 {
            return Err(ErrorKind::InvalidInput.into());
        }
        let mut cid = [0; 16];
        getrandom::fill(&mut cid).map_err(|_| io::Error::other("source identifier unavailable"))?;
        cid[6] = (cid[6] & 15) | 64;
        cid[8] = (cid[8] & 63) | 128;
        let interface: Ipv4Addr = output_interface
            .parse()
            .map_err(|_| ErrorKind::InvalidInput)?;
        if !(1..=223).contains(&interface.octets()[0]) {
            return Err(ErrorKind::InvalidInput.into());
        }
        // Bind to the selected local source for unicast; explicitly select the
        // outgoing adapter for multicast rather than relying on the OS route.
        let socket = UdpSocket::bind((interface, 0))?;
        if destination.is_none() {
            socket2::SockRef::from(&socket).set_multicast_if_v4(&interface)?;
        }
        socket.set_nonblocking(true)?;
        socket.set_multicast_loop_v4(false)?;
        Ok(Self {
            socket,
            destination,
            cid,
            priority,
            sequences: BTreeMap::new(),
        })
    }

    pub fn cid_hex(&self) -> String {
        self.cid
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect::<Vec<_>>()
            .concat()
    }
    pub fn send(&mut self, universe: u16, slots: &[u8], terminated: bool) -> io::Result<()> {
        let sequence = self.sequences.get(&universe).copied().unwrap_or(0);
        let packet = encode(
            self.cid,
            self.priority,
            sequence,
            universe,
            slots,
            terminated,
        )?;
        let addr = self.destination.unwrap_or_else(|| group(universe));
        if self.socket.send_to(&packet, (addr, 5568))? != packet.len() {
            return Err(ErrorKind::WriteZero.into());
        }
        self.sequences.insert(universe, sequence.wrapping_add(1));
        Ok(())
    }
}

fn encode(
    cid: [u8; 16],
    priority: u8,
    sequence: u8,
    universe: u16,
    slots: &[u8],
    terminated: bool,
) -> io::Result<Vec<u8>> {
    if !(1..=63999).contains(&universe) || !(1..=512).contains(&slots.len()) || priority > 200 {
        return Err(ErrorKind::InvalidInput.into());
    }
    let mut bytes = vec![0; 126 + slots.len()];
    bytes[..16].copy_from_slice(b"\x00\x10\x00\x00ASC-E1.17\x00\x00\x00");
    for start in [16, 38, 115] {
        let length = 0x7000 | (bytes.len() - start) as u16;
        bytes[start..start + 2].copy_from_slice(&length.to_be_bytes());
    }
    bytes[21] = 4;
    bytes[22..38].copy_from_slice(&cid);
    bytes[43] = 2;
    bytes[44..48].copy_from_slice(b"Luma");
    bytes[108] = priority;
    bytes[111] = sequence;
    bytes[112] = if terminated { 64 } else { 0 };
    bytes[113..115].copy_from_slice(&universe.to_be_bytes());
    bytes[117..123].copy_from_slice(&[2, 0xa1, 0, 0, 0, 1]);
    bytes[123..125].copy_from_slice(&(slots.len() as u16 + 1).to_be_bytes());
    bytes[126..].copy_from_slice(slots);
    Ok(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn output_binds_explicit_interface_without_sending() {
        let unicast = Output::new("127.0.0.1", 100, "127.0.0.1").unwrap();
        assert_eq!(
            unicast.socket.local_addr().unwrap().ip(),
            Ipv4Addr::LOCALHOST
        );
        let multicast = Output::new("multicast", 100, "127.0.0.1").unwrap();
        assert_eq!(
            multicast.socket.local_addr().unwrap().ip(),
            Ipv4Addr::LOCALHOST
        );
        for invalid in ["", "0.0.0.0", "239.255.0.1", "bad"] {
            assert!(Output::new("multicast", 100, invalid).is_err());
        }
    }

    #[test]
    fn wire_boundaries_and_termination() {
        let cid = [42; 16];
        let bytes = encode(cid, 200, 255, 63999, &[128; 512], true).unwrap();
        assert_eq!(bytes.len(), 638);
        assert_eq!(bytes[108], 200);
        let data = super::super::packet::parse(&bytes).unwrap();
        assert_eq!(data.cid, cid);
        assert_eq!(data.sequence, 255);
        assert_eq!(data.universe, 63999);
        assert_eq!(data.slots, [128; 512]);
        assert!(data.terminated);
        assert_eq!(group(300), Ipv4Addr::new(239, 255, 1, 44));
        for addr in [
            "0.0.0.0",
            "239.255.0.1",
            "255.255.255.255",
            "192.0.2.255",
            "localhost",
        ] {
            assert!(destination_ip(addr).is_err());
        }
        assert!(destination_ip("multicast").unwrap().is_none());
        assert!(destination_ip("192.0.2.1").unwrap().is_some());
        for (priority, u, n) in [(201, 1, 1), (100, 0, 1), (100, 64000, 1), (100, 1, 513)] {
            assert!(encode(cid, priority, 0, u, &vec![0; n], false).is_err());
        }
    }
}
