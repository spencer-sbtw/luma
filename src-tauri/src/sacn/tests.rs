use super::*;
use std::time::Duration;

#[test]
fn patch_updates_keep_only_subscribed_sources() {
    let now = Instant::now();
    let mut streams = Streams::new(&[]);
    streams.receive(&fixture(1, &[1]), now);
    assert!(streams.samples(now).is_empty());
    streams.subscribe(&[1, 2]);
    streams.receive(&fixture(1, &[10]), now);
    streams.receive(&fixture(2, &[20]), now);
    streams.subscribe(&[2, 3]);
    let samples = streams.samples(now);
    assert_eq!(samples.len(), 1);
    assert_eq!(samples[0].slots, vec![20]);
}

#[test]
fn suspension_discards_bounded_backlog_before_resuming() {
    let now = Instant::now();
    let mut sampler = Sampler::new(&[1], now);
    let packet = fixture(1, &[64]);
    let mut queued = 130;
    let mut read = |buf: &mut [u8]| {
        if queued == 0 {
            return Err(ErrorKind::WouldBlock.into());
        }
        queued -= 1;
        buf[..packet.len()].copy_from_slice(&packet);
        Ok(packet.len())
    };
    assert!(sampler.poll(now + LOSS, &mut read).unwrap().is_empty());
    assert_eq!(queued, 2);
    let continuous = |buf: &mut [u8]| {
        buf[..packet.len()].copy_from_slice(&packet);
        Ok(packet.len())
    };
    assert!(sampler.poll(now + LOSS, continuous).unwrap().is_empty());
    sampler
        .poll(now + LOSS, |_| Err(ErrorKind::WouldBlock.into()))
        .unwrap();
    let fresh = sampler.poll(now + LOSS, continuous).unwrap();
    assert_eq!(fresh[0].slots, [64]);
    let stale = sampler
        .poll(now + LOSS * 2, |_| Err(ErrorKind::WouldBlock.into()))
        .unwrap();
    assert_eq!(stale[0].age_ms, 2500);
    assert!(sampler
        .poll(now + LOSS * 2, |_| Err(ErrorKind::ConnectionReset.into()))
        .is_err());
}

// Synthetic E1.31 data packet with a non-network test source.
fn fixture(universe: u16, slots: &[u8]) -> Vec<u8> {
    let mut bytes = vec![0; 126];
    bytes.extend_from_slice(slots);
    bytes[..16].copy_from_slice(b"\0\x10\0\0ASC-E1.17\0\0\0");
    bytes[21] = 4;
    bytes[22] = 1;
    bytes[43] = 2;
    bytes[44..48].copy_from_slice(b"Test");
    bytes[108] = 100;
    bytes[113..115].copy_from_slice(&universe.to_be_bytes());
    bytes[117..123].copy_from_slice(&[2, 0xa1, 0, 0, 0, 1]);
    bytes[123..125].copy_from_slice(&(1 + slots.len() as u16).to_be_bytes());
    for (start, fixed) in [(16, 110), (38, 88), (115, 11)] {
        let len = 0x7000 + fixed + slots.len() as u16;
        bytes[start..start + 2].copy_from_slice(&len.to_be_bytes());
    }
    bytes
}

#[test]
fn rejects_unsafe_bind_parameters_before_io() {
    assert!(validate("0.0.0.0", &[]).is_ok());
    assert!(validate("0.0.0.0", &[1, 63999]).is_ok());
    for ip in [
        "",
        "host",
        "0.1.2.3",
        "::1",
        "239.255.0.1",
        "255.255.255.255",
    ] {
        assert!(validate(ip, &[1]).is_err());
    }
    for universes in [&[0][..], &[64000], &[1, 1], &(1..=513).collect::<Vec<_>>()] {
        assert!(validate("192.0.2.1", universes).is_err());
    }
    assert!(validate("192.0.2.1", &[1, 63999]).is_ok());
    assert!(validate("192.0.2.1", &(1..=512).collect::<Vec<_>>()).is_ok());
}

#[test]
fn checks_every_pdu_and_returns_only_dmx_slots() {
    let mut bytes = fixture(63999, &[51; 512]);
    bytes[637] = 200;
    let data = packet::parse(&bytes).unwrap();
    assert_eq!(data.universe, 63999);
    assert_eq!(data.slots.len(), 512);
    assert_eq!(data.slots[0], 51);
    assert_eq!(data.slots[511], 200);
    for n in 0..638 {
        assert!(packet::parse(&bytes[..n]).is_none());
    }
    for i in [
        0, 2, 4, 16, 17, 21, 38, 39, 43, 110, 115, 116, 117, 118, 119, 122, 124, 125,
    ] {
        bytes[i] ^= 1;
        assert!(packet::parse(&bytes).is_none(), "offset {i}");
        bytes[i] ^= 1;
    }
    bytes[112] = 0x80;
    assert!(packet::parse(&bytes).is_none());
    assert!(packet::parse(&fixture(1, &[0; 513])).is_none());
    assert!(packet::parse(&fixture(0, &[1])).is_none());
    assert!(packet::parse(&fixture(64000, &[1])).is_none());
}

#[test]
fn per_universe_source_lock_expires_and_termination_clears() {
    let mut streams = Streams::new(&[1, 2]);
    let now = Instant::now();
    streams.receive(&fixture(3, &[1]), now);
    assert!(streams.samples(now).is_empty());
    streams.receive(&fixture(1, &[12, 34]), now);
    streams.receive(&fixture(2, &[11]), now);
    let mut other = fixture(1, &[0]);
    other[22] = 2;
    other[111] = 1;
    streams.receive(&other, now + Duration::from_millis(2499));
    let stale = streams.samples(now + LOSS);
    assert_eq!(stale[0].slots, [0]);
    assert_eq!(stale[0].age_ms, 1);
    assert_eq!(streams.snapshot(1..2, now + LOSS), [(1, vec![0])]);
    streams.receive(&other, now + LOSS);
    assert_eq!(streams.samples(now + LOSS)[0].slots, [0]);
    other[111] = 2;
    other[112] = 0x40;
    streams.receive(&other, now + LOSS);
    let remaining = streams.samples(now + LOSS);
    assert_eq!(remaining.len(), 1);
    assert_eq!(remaining[0].universe, 2);
}

#[test]
fn highest_priority_wins_monitor_and_recording() {
    let now = Instant::now();
    let mut streams = Streams::new(&[1]);
    let mut idle = fixture(1, &[10]);
    idle[108] = 1;
    streams.receive_from(&idle, now, Some("192.0.2.2".parse().unwrap()));
    let mut console = fixture(1, &[100]);
    console[22] = 2;
    streams.receive_from(&console, now, Some("192.0.2.10".parse().unwrap()));
    assert_eq!(streams.samples(now)[0].slots, [100]);
    assert_eq!(streams.snapshot(1..2, now)[0].1, [100]);
    let rows = serde_json::to_value(streams.sources(1, now)).unwrap();
    assert_eq!(rows[0]["priority"], 100);
    assert_eq!(rows[0]["ip"], "192.0.2.10");
    assert_eq!(rows[0]["automatic"], true);
    assert_eq!(rows[1]["priority"], 1);
    assert_eq!(rows[1]["automatic"], false);
    console[111] = 1;
    console[112] = 0x40;
    streams.receive(&console, now);
    assert_eq!(streams.samples(now)[0].slots, [10]);
    assert_eq!(streams.sources(1, now).len(), 1);
    assert_eq!(streams.snapshot(1..2, now)[0].1, [10]);
    assert!(streams.sources(1, now + LOSS).is_empty());
}

#[test]
fn late_high_priority_source_can_enter_full_bounded_table() {
    let now = Instant::now();
    let mut streams = Streams::new(&[1]);
    for id in 0..16 {
        let mut packet = fixture(1, &[id]);
        packet[22] = id;
        packet[108] = if id == 15 { 100 } else { 1 };
        streams.receive(&packet, now);
    }
    assert_eq!(streams.sources(1, now).len(), 8);
    assert_eq!(streams.samples(now)[0].slots, [15]);
}

#[test]
fn sequence_wrap_duplicates_late_packets_and_reset() {
    let now = Instant::now();
    let mut streams = Streams::new(&[1]);
    for (sequence, value, expected) in [
        (255, 5, 5),
        (0, 7, 7),
        (0, 9, 7),
        (237, 11, 7),
        (236, 12, 12),
    ] {
        let mut data = fixture(1, &[value]);
        data[111] = sequence;
        streams.receive(&data, now);
        assert_eq!(streams.samples(now)[0].slots, [expected]);
    }
}

#[test]
fn records_three_hundred_universes_across_bounded_batches() {
    let now = Instant::now();
    let universes: Vec<_> = (1001..1301).collect();
    let mut sampler = Sampler::new(&universes, now);
    let mut packets = universes.iter().map(|&u| fixture(u, &[u as u8; 512]));
    while sampler
        .drain(now, |buf| {
            let packet = packets.next().ok_or(ErrorKind::WouldBlock)?;
            buf[..packet.len()].copy_from_slice(&packet);
            Ok((packet.len(), None))
        })
        .unwrap()
    {}
    let frames = sampler.streams.snapshot(1001..1301, now);
    assert_eq!(frames.len(), 300);
    assert_eq!(sampler.streams.filtered(now, |u| u == 1200).len(), 1);
    for (u, slots) in frames {
        assert_eq!(slots, [u as u8; 512]);
    }
    assert!(sampler.streams.snapshot(1001..1301, now + LOSS).is_empty());
}

#[test]
fn shared_groups_survive_preview_switch_and_capture_stop() {
    let mut active = BTreeSet::new();
    let mut changes = Vec::new();
    let mut change = |u, join| {
        changes.push((u, join));
        Ok(())
    };
    sync_groups(&mut active, &BTreeSet::from([1]), &mut change).unwrap(); // preview
    sync_groups(&mut active, &BTreeSet::from([1, 2]), &mut change).unwrap(); // capture 1-2
    sync_groups(&mut active, &BTreeSet::from([1, 2, 3]), &mut change).unwrap(); // preview 3
    sync_groups(&mut active, &BTreeSet::from([1, 2]), &mut change).unwrap(); // preview off
    sync_groups(&mut active, &BTreeSet::from([2]), &mut change).unwrap(); // capture off, preview 2
    assert_eq!(active, BTreeSet::from([2]));
    assert_eq!(
        changes,
        [(1, true), (2, true), (3, true), (3, false), (1, false)]
    );
}

#[test]
fn failed_join_rolls_back_only_new_groups() {
    let mut active = BTreeSet::from([1]);
    let mut changes = Vec::new();
    let result = sync_groups(&mut active, &BTreeSet::from([1, 2, 3]), |u, join| {
        changes.push((u, join));
        if u == 3 {
            Err(ErrorKind::AddrNotAvailable.into())
        } else {
            Ok(())
        }
    });
    assert!(result.is_err());
    assert_eq!(active, BTreeSet::from([1]));
    assert_eq!(changes, [(2, true), (3, true), (2, false)]);
}

#[test]
fn wildcard_udp_listener_receives_same_host_unicast_and_explains_filtered_frames() {
    // The ephemeral port is not the application's sACN port; nothing goes to a lighting network.
    let socket = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0)).unwrap();
    let local = (Ipv4Addr::LOCALHOST, socket.local_addr().unwrap().port());
    let mut receiver = Receiver::from_socket(socket, &[1], Ipv4Addr::LOCALHOST).unwrap();
    let sender = UdpSocket::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
    let valid = fixture(1, &[12, 42]);
    let mut preview = valid.clone();
    preview[112] = 0x80;
    let mut synced = valid.clone();
    synced[110] = 1;
    let mut non_dmx = valid.clone();
    non_dmx[125] = 0xdd;
    let wrong_universe = fixture(2, &[79]);
    let empty_slots = fixture(1, &[]);
    for data in [
        &valid,
        &preview,
        &synced,
        &non_dmx,
        &wrong_universe,
        &empty_slots,
        &valid,
    ] {
        sender.send_to(data, local).unwrap();
    }
    let deadline = Instant::now() + Duration::from_secs(2);
    while receiver.diagnostics().total < 7 && Instant::now() < deadline {
        receiver.drain().unwrap();
        std::thread::sleep(Duration::from_millis(2));
    }
    let stats = serde_json::to_value(receiver.diagnostics()).unwrap();
    assert_eq!(stats["interface"], "127.0.0.1");
    assert_eq!(stats["total"], 7);
    assert_eq!(stats["loopback"], 7);
    assert_eq!(stats["accepted"], 1);
    assert_eq!(stats["preview"], 1);
    assert_eq!(stats["synchronized"], 1);
    assert_eq!(stats["nonDmx"], 1);
    assert_eq!(stats["invalid"], 1);
    assert_eq!(stats["unsubscribed"], 1);
    assert_eq!(stats["staleOrDuplicate"], 1);
    assert_eq!(receiver.preview()[0].slots, [12, 42]);
    let rows = serde_json::to_value(receiver.sources(1)).unwrap();
    assert_eq!(rows[0]["ip"], "127.0.0.1");
}

#[test]
fn scene_capture_uses_only_sources_observed_since_recording_started() {
    let now = Instant::now();
    let mut streams = Streams::new(&[1]);
    let pre_record = fixture(1, &[111]);
    streams.receive(&pre_record, now);
    let start = now + Duration::from_millis(1);
    assert_eq!(streams.samples(start)[0].slots, [111]);
    assert!(streams.snapshot_since(1..2, start, Some(start)).is_empty());
    let mut new = fixture(1, &[12]);
    new[111] = 1;
    streams.receive(&new, start);
    assert_eq!(
        streams.snapshot_since(1..2, start, Some(start)),
        [(1, vec![12])]
    );
}
