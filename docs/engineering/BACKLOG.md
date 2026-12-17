# Engineering backlog

## Already in the [roadmap](ROADMAP.md)

These items extend the current session tools. Keep each change with its existing milestone.

### M1 · Network inventory and monitoring

Lighting protocols and desktop UX should connect the existing unicast receiver to the planned network interface picker and diagnostics. It currently samples up to 16 patched universes and tracks the first active source per universe.

**Acceptance** — Inventory and plot share one input service. Interface removal and explicit stop release the socket and clear live levels. Simulate stale, terminated and competing streams. Record platform and hardware results separately.

### M2 · Save, reopen and place fixtures on plans

Project data and plot editor should move the in-memory patch into a versioned project. Keep fixture IDs, profile and mode references, patch and page placements independent of transient frames. Define an explicit transform from percentage positions to calibrated plan coordinates.

**Acceptance** — Reopen and migrate test projects with identities, mappings and placements intact. Preserve unresolved profile references. Zoom, DPI, page rotation and patch edits leave canonical positions unchanged. Loading never starts a listener.

### M3 · grandMA2 patch import and reconciliation

The current session-only preview supports bounded grandMA2 XML, MVR 1.5/1.6 and GDTF 1.1/1.2 files. Operators explicitly map source universes to sACN before adding patched fixtures. It does not persist imports, infer stage coordinates, or resolve ambiguous profile/mode references automatically.

MA2 import needs sanitised XML export examples with known expected results. Keep console universes explicitly mapped to sACN. Preview overlaps, missing profiles, unknown footprints, ambiguous identities, unpatched fixtures and multiple breaks before applying changes.

**Acceptance** — A unique, verified profile and mode match can be suggested automatically. Require review for ambiguous matches. Reimport by stable source identity preserves internal IDs and manual positions across renames and address changes. Test cancellation, undo, malformed XML, external entity rejection and resource limits.

## Deferred pending evidence or design

### dmXLAN exchange beyond the XML 4.0 node subset

Show File Import (current agent ID `ma2-import`), Project Data and Lighting Protocols should collect sanitised examples with known producer builds and expected values. Compare paired full and partial files, CSV summary and softpatch exports. Verify subnet masks, Art-Net encoding and sentinel values, multi-route ports, RDM flags, populated fixture patches, groups and coordinate transforms before expanding [the compatibility matrix](adr/0004-dmxlan-import.md).

**Acceptance** — Version-specific fixtures cover every supported mapping and reject ambiguous values. Preserve unresolved data in preview. M2 storage must keep local UUIDs and manual placements. Require stable source evidence and explicit review before updating any existing record. Never start monitoring or write hardware on import.

### Extended sACN reception

Lighting protocols should extend M1 after verifying multicast interface behaviour and defining source selection, priority, merge and synchronisation rules against the applicable standard. Test bounded subscriptions, source loss and failover, delayed frames and leaving groups on stop across all three platforms. The [scene engine](adr/0007-scenes-web.md) now supports explicit playback and optional multicast capture. Wider discovery and source merging remain deferred.

### grandMA2 profile library import

MA2 import and architecture need documented profile exports and representative modes before extending the generic 8-bit library. Define versioned profile identity and mappings for coarse/fine channels, ranges and unsupported attributes. Test exact mode and footprint matches, conflicting revisions and similar names. Retain unresolved records without guessing channel order or replacing existing profiles.

### Authenticated LAN interface

The [local browser console](../SCENES.md) serves loopback only. LAN access remains deferred.

Architecture and desktop UX need a host design because patch state currently lives in the desktop view and privileged commands use local IPC. Define a shared session owner, a versioned browser API and a bounded live stream. Reuse the React plot and frame validation. Keep hosting off by default and let the operator choose the interface.

**Acceptance** — Specify transport protection, local pairing, session expiry and revocation. Deny unauthenticated access and enforce permissions on the server. Viewers can inspect the plot and see stale or disconnected states. They cannot change the patch, listener or devices. Configuration requires a separate grant and retains M4 review and confirmation. Test reconnects, slow clients, revoked sessions, keyboard and touch interaction on 16:9, 16:10, ultrawide, tablet and phone layouts.

### Verified updates

QA and release engineering need an approved release source, signing and key rotation policy, platform packages and a recovery plan under M5. A manually supplied release notice is informational and cannot authorise installation.

**Acceptance** — Verify release metadata and the correct platform artifact before offering installation. Show version, release notes and a dismissible notification. Require explicit approval. Reject invalid signatures, altered files, wrong targets and downgrades. Exercise interrupted updates and recovery on Windows, Linux and macOS, preserving projects, settings and fixture profiles. Offline use remains available.
