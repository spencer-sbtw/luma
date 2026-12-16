# MVP build sequence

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
