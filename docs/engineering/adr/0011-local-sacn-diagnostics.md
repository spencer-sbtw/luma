# 0011 – Local sACN receive diagnostics and interface selection

The desktop receiver binds UDP 5568 to the IPv4 wildcard, including loopback. Multicast membership is separate: the operating system chooses the interface by default, or an explicit local IPv4 address is supplied to the socket join operation. Changing that address replaces the monitor socket only while no capture is active; an active recording keeps its original interface and subscriptions. The same interface is inherited by scene capture even if preview is in unicast-only mode.

The new read-only desktop command read_input_diagnostics_v1 returns bounded, saturating u32 counters since the receiver opened: received datagrams (and loopback arrivals), accepted packets, unsupported preview/sync/alternate-start-code packets, invalid packets, unsubscribed universes, and stale/duplicate/capacity rejects. It returns the selected address and current universe memberships, not packet payloads or logs. No browser API or output permission is changed.

Only valid, unsubscribed-filtered, null-start-code data participates in highest-priority source selection. A zero-slot packet cannot enter the data path; an otherwise-valid termination can still remove a source. Recording only selects cached frames observed at or after the capture's start. This avoids copying earlier preview data, but it does not promise a synchronized packet-exact recorder or fix all live playback issues.

Regression tests bind an ephemeral UDP port on the same host and send synthetic packets only to localhost. They verify loopback reception and each rejected category. No hardware traffic, network settings or firewall changes are required. The selected multicast address still needs on-site validation.
