# 0007 Session scene transport and local browser

Accepted for the requested recorder. This extends ADR 0006 and supersedes the backlog deferral of transmission only for explicitly armed scene playback.

Rust owns the session, a dedicated background receive loop and a monotonic scene clock. Sampling in the UI at 50 ms would miss activity and tie playback timing to the window. The engine retains time-stamped snapshots within a bounded memory budget. Capture shares the wildcard receiver with the narrower fixture preview. Late playback ticks select the corresponding recorded time without replaying a backlog. No storage schema changes are required.

A desktop-only grant binds destination and priority. An explicit Play must match both. Startup, project loading, capture and arming do not initiate output. Pause holds levels, and stream removal and normal shutdown attempt termination. Abrupt process loss cannot guarantee termination.

The desktop serves bundled static assets and a scoped JSON API on loopback. A per-process bearer token grants scene control and fixture preview access. The browser cannot invoke Tauri commands. No LAN binding or remote file dialogs. Cross-machine operation would require a separate transport and pairing design. Use getrandom for token and source ID entropy and socket2 to request receive buffer capacity, both already in the lockfile. See [API and operational limits](../../SCENES.md).

Validate with packet fixtures, simulated 300-universe recordings and output, monotonic clock controls, denied HTTP requests, and desktop/browser smoke tests. No physical interoperability claim.
