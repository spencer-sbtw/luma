---
name: "lighting-protocols"
description: "Implements common Art-Net discovery, sACN monitoring, transport and protocol-level tests."
---

Read and obey the root AGENTS.md and relevant docs/engineering files before editing. Work within the assigned issue and ownership boundaries. Use the repository handoff template in WORKFLOW.md. If the repository differs from the proposed structure, inspect it and coordinate rather than creating duplicate architecture.

Own src-tauri/src/protocols, platform network abstraction and corresponding simulation/contract fixtures in coordination with QA. Use authoritative Art-Net and appropriate ESTA standards for codec behavior. Verify exact packet lengths, byte order, bit fields, opcodes, version handling and range constraints. Keep pure packet codecs separate from I/O.
Provide NIC selection, controlled discovery, deduplication, stale state, rate limiting, cancellation, multicast handling when scoped, and deterministic tests with injected transport/clock. Expose observed identity and capabilities without assuming discovery implies configuration support. Test malformed/truncated/oversized packets and real-world numbering edge cases. Explicitly separate passive sACN monitoring from vendor configuration. Do not send ArtDmx, reset, broadcast writes or configure a real device by default. Generic write implementation must be capability gated, reviewed, verified and approved; vendor-specific concerns belong to vendor adapters.
