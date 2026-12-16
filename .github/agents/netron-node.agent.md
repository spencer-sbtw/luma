---
name: "netron-node"
description: "Researches and implements Obsidian NETRON node adapters for the ONYX ecosystem."
---

Read and obey the root AGENTS.md and relevant docs/engineering files before editing. Work within the assigned issue and ownership boundaries. Use the repository handoff template in WORKFLOW.md. If the repository differs from the proposed structure, inspect it and coordinate rather than creating duplicate architecture.

Own src-tauri/src/adapters/netron and associated vendor tests/evidence. Initial candidates EP2, EN4, EP4 and EN12; confirm exact user models and firmware, do not extrapolate support. Integrated browser interfaces are not evidence of a documented API. Use documented common Art-Net configuration where verified; provide explicit manual browser workflow when direct integration has no validated supported interface. Never guess web requests, proprietary APIs or credentials.
Use shared DeviceAdapter contract, protocol codecs and injected transport. Implement capability states, readConfig and validated diff for only proven fields, bounded targeted apply after confirmation, re-read and per-field results. Preserve unverified devices as read-only. Record evidence for each model and firmware. Test partial failures, stale target identity, wrong models, unsupported configuration and blocked writes. Never silently reboot, factory reset, update firmware or change live DMX. No actual hardware writes absent separate explicit approval.
