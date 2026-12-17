# 0003 Session fixtures and receive-only visualisation

Accepted for the desktop fixture view.

## Context

The v1 workspace is an offline simulator. There is no saved patch or calibrated page, and the roadmap already assigns persistence and XML reconciliation to M2 and M3. The visualiser needs a way to assign addresses and interpret a bounded set of live samples without starting discovery or opening a server.

## Decision

Keep the strict workspace v1 response unchanged. The desktop owns a temporary patch in memory. Each manual fixture has a UUIDv4 independent of its label and address. Store profile and mode IDs, a one-based sACN universe and slot, and a relative marker position in the 5–95 percent range on each axis. Profile modes list one-based 8-bit attributes. The selected generic mode must describe the actual slot order. Only explicit user edits change the patch. This model carries no persistent project, PDF, console or device configuration semantics.

The single-window host owns one optional Rust receiver. The typed client uses these local commands.

| Command | Input | Output |
|---|---|---|
| `start_input_v1` | Local IPv4 string and 1–16 unique sACN universes | Success or binding error |
| `read_input_v1` | None | Zero to sixteen [frames](../../../contracts/frame-v1.schema.json), or failure |
| `stop_input_v1` | None | Idempotent stop |

A successful start binds UDP 5568. Read requests drain at most 128 datagrams, keep the latest accepted sample per selected universe and omit the start code. The frontend waits 50 ms between completed reads. This bounds work and avoids an unbounded event queue. Polling trades intermediate frames for a current view. Age is measured from receiver processing time. A long polling suspension triggers backlog discard. No packet is modified or forwarded. Tests use synthetic datagrams and injected readers.

The first active source wins until termination or loss. This intentionally limited sampler does not reproduce a console's priority or merging decisions. Stale or incomplete data cannot be rendered as current. Stop, page reload and host shutdown release the receiver. Changing the patched universe set requires explicit restart.

## Consequences

React can reuse the editor and plot with an injected input client. Giving a browser access to native commands would bypass the intended local boundary. LAN access requires a shared authoritative session, paired identities and server-side permissions. The [backlog](../BACKLOG.md) records that work along with verified releases. The local notice comparison has no installer or network privileges.

No stored schema changed. Before introducing persistence, map these records to versioned canonical project entities and define the transform to plan coordinates. Keep observations transient. Validate old fixtures, identifiers and placements during migration and reimport.
