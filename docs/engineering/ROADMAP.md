# MVP build sequence

## Delivery status

| Area | Completed locally | Outstanding |
|---|---|---|
| M0 foundation | Desktop host, typed IPC, simulator, shared schemas and automated gates | Independent Linux and macOS startup results |
| Fixture view | Responsive desktop layout, generic profile library, manual patch validation, movable 2D markers, automatic wildcard unicast input and level projection | Lab verification and cross-platform layout checks |
| M1 inventory | A bounded sACN input for patched fixtures is available for reuse | NIC picker, diagnostics, Art-Net and wider monitoring |
| M2 offline project | Relative positions survive manual patch edits within a session | Project storage, migration, calibrated plans and undo |
| dmXLAN exchange | [XML 4.0 node preview](adr/0004-dmxlan-import.md), reviewed project nodes, primary sACN bindings, batch undo and PDF placement | More format evidence, identity reconciliation and persistent raw metadata |
| M3 import | Bounded grandMA2 XML, MVR 1.5/1.6 and GDTF 1.1/1.2 previews; explicit source-universe mapping and reviewable fixture modes and patches | Sanitised real exports, richer profile matching, reimport reconciliation and placement persistence |
| M4 configuration | No device writes enabled | Evidence and reviewed configuration workflows |
| M5 release | Offline version comparison and plain-text release notices | Signed feed, notification service, verified install and recovery |

The [engineering backlog](BACKLOG.md) tracks deferred authenticated LAN hosting, extended sACN reception, profile import and signed updates. The milestones below describe the full intended scope. The fixture view does not complete the inventory, project or import milestones.

## 0 — Foundation
Lead + architecture: adopt stack, bootstrap cross-platform app, folder layout, typed IPC, CI and simulator, project schema v1, test commands and initial ADRs. Exit: app opens offline on target platforms (where runners available), deterministic tests, no live network writes. Platform gaps reported explicitly.

## 1 — Read-only network inventory
Protocols: NIC picker, Art-Net discovery, deduplication, node metadata, port/status observations, manual targets where supported, optional sACN monitor. Desktop UX: sortable/filterable node/port tables, connection state, last seen, diagnostics. Exit: simulated multi-node inventory, offline/stale state, correct address conversion, safe selected NIC handling.

## 2 — Offline project and plan
Project-data + plot-editor: versioned save/open, PDF import and page selection, pan/zoom/rotate, two-point scale calibration if needed, place/edit node markers, labels, selection, undo/redo, layers, PDF/placement persistence. Support multi-page plan IDs. Exit: reopen project with identical canonical coordinates, no internet/hardware needed.

## 3 — MA2 patch and fixture mapping
MA2 importer: use real user-provided or sanitised sample exports; preview, validate/normalise, preserve unknown and multi-break patch, reconcile stable IDs, warning report, manual placement or optional transform of source positions if present, explicit console-universe map. Plot editor: fixture markers, optional logical node-port-to-fixture lines, filters by universe/node, unresolved/ambiguous route styling. Exit: import/re-import preserves existing node/fixture positions; mapping tested across numbering boundaries. No MA2 showfile assumptions or writes to console.

## 4 — Node configuration
LSC and NETRON agents research in parallel against agreed adapter contract. Start documented generic and model-specific read/validate capabilities. Add only verified targeted write fields, per-device diffs, confirmation, operation state, post-write verification, recovery instructions and audit. Unverified devices stay read-only. Exit: simulator passes; actual hardware acceptance must be performed on named model/firmware before marking hardware-verified. No firmware, reset, live DMX output or automated IP change.

## 5 — Hardening and release
QA: test CI across Windows/macOS/Linux, real NIC behavior when available, visual smoke and accessibility checks, malformed input, performance with large plots and inventories, offline package portability, regression tests. Packaging/signing/notarization depends on credentials and platform tooling. Document supported and unsupported hardware, deployment and recovery. Do not release artifacts without approval.

## Later, separate scope
RDM configuration, routing/cable tracing, full live DMX monitoring/test output, additional show importers, export/print plots, custom fixture symbols and additional vendors. Implement each through the existing interfaces; revisit architecture only via ADR.
