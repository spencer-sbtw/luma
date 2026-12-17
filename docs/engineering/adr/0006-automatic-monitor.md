# 0006 Automatic sACN receive-only monitoring

Accepted. Supersedes the manual listener lifecycle in ADR 0003.

The main venue plan needs live levels as soon as fixtures are patched. The desktop subscribes on 0.0.0.0 UDP 5568 at workspace startup. A per-interface picker and a manual restart after each patch change would interrupt this workflow.

The v1 command shapes remain compatible. Start also accepts an empty subscription and reconfigures an existing receiver on the same address. The UI monitors the lowest 16 distinct patched universes, reports overflow and retries errors after two seconds. Closing the workspace releases the receiver. No project migration is required.

All IPv4 interfaces can receive unsolicited packets. Existing packet validation, polling bounds, first-source policy and unicast-only scope still apply. No discovery, multicast joins, firewall changes or output are enabled. Project editing remains available when binding fails.

The hook tests cover automatic subscription, retries and late replies. Rust sampler tests check validation and subscription updates. Hardware interoperability remains unverified.
