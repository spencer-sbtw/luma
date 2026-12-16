# Proposed architecture (greenfield baseline)

## Stack decision
- Tauri 2 desktop host, Rust backend for UDP sockets, protocols, vendor adapters, file validation and persistence.
- React + strict TypeScript for accessible UI, PDF.js for PDF raster/tile rendering, a Canvas-based overlay behind a small renderer interface (evaluate Konva or an equivalent before locking it in).
- Repository-local project format: versioned JSON manifest and assets in an atomic project bundle (ZIP implementation to be selected in ADR). Keep project data local by default; no accounts, cloud service or mandatory online connectivity. Choose dependencies after checking licensing, cross-platform support and maintenance. No irreversible commitment to the renderer or bundle library.

## Proposed layout
```
src/
  app/                         composition root, navigation, app state integration
  domain/                      TS boundary types, pure presentation-domain helpers
  features/
    devices/                   discovery and config UI
    patch/                     patch import review UI
    plot/                      PDF and overlay editing, rendering, gestures
    projects/                  file/open/save UI
  shared/                      accessible components, typed IPC client
src-tauri/
  src/
    domain/                    canonical entities, validation and errors
    application/               use cases and orchestration
    ipc/                       narrow commands/events and DTOs
    protocols/
      artnet/                  codecs, discovery/address mapping
      sacn/                    stream decoder and monitoring
      rdm/                     optional, evidence-backed support
    adapters/
      lsc/                     LSC-specific capabilities/configuration
      netron/                  NETRON-specific capabilities/configuration
      generic_artnet/          documented common capabilities
    importers/
      ma2/                     XML parser, normalization, import reporting
    persistence/               bundle writer/reader, migrations, assets
    platform/                  NIC enumeration, socket setup and file access
    simulation/                deterministic virtual hardware and fixtures
tests/                         integration, regression, e2e
docs/engineering/              ADRs, support matrix, architecture and roadmap
```

## Dependency rules
UI -> typed IPC client -> IPC handlers -> application services -> domain interfaces. Protocol codecs, domain validation and import normalization must remain independently testable. Adapters implement ports defined by core/application; composition root supplies concrete implementations. UI may not import native networking or vendor configuration logic. Keep canonical Rust/TypeScript boundary types generated from or validated against one schema; contract drift fails CI. No circular dependencies.

## Canonical model and contracts (initial proposals, not implementation)
- Project: stable ID, schema version, app version, named venues/plan pages, asset references and calibration metadata.
- Device: internal UUID; observed vendor/model/firmware; identity evidence (MAC, UUID or appropriate protocol identifier); observed IP; lastSeen/health; discovery network interface. IP and name are mutable, not primary identity. Handle missing identity and duplicate IP explicitly.
- Port: stable device + physical port identity, direction (input/output/off), bindings, merge mode, RDM availability, vendor-specific properties only through typed capability metadata. Support multiple protocol bindings when the actual hardware supports them.
- ProtocolAddress: tagged ArtNet {net, subnet, universe} (wire: 7/4/4 bits; Port-Address 0..32767); Sacn {universe} (1..63999). Internal MA2 patch Universe is 1-based (subject to validated import); DMX slot is 1..512. Project maps console universes explicitly to protocol-specific addresses: don't assume offsets or cross-protocol equivalence.
- Fixture: internal UUID, source identity (import origin + stable MA2 identifying fields), label, fixture ID/channel ID if available, optional fixture type/mode, patch break(s) / subfixtures and footprint when known, optional source coordinates. Preserve unpatched and ambiguous fixtures; never infer footprint if unavailable.
- Placement: entity ID, plan page ID, canonical plan coordinates, optional rotation; distinct from source XYZ and screen pixels. A fixture can be unplaced. Node placement and port configuration are independent.
- Association: logical candidate routes between fixture patch and node output port(s) using project universe mapping; allow explicit physical route/notes and manual override. Flag duplicates, missing patch, conflicting or ambiguous routes; do not equate matching universes with a physical wire.
- Runtime observation: separate transient snapshots and stale/unknown states, never overwrite stored desired configuration or placements when polling.
- Import preview: records, warnings, source identity, proposed matches/conflicts, intended changes; applying is transactional, undoable and never sends node writes.
- Config diff: immutable expected current snapshot/version, target device identity, supported changed fields, proposed values, risk level; explicit confirmation token bound to exact device and diff; execution returns verified/failed/indeterminate per field and re-read evidence. No automatic retry of mutations.

Interface sketches (names subject to agreed ADR):
- DeviceAdapter: match(observation), capabilities(model, firmware), readConfig(identity), validatePatch(current, desired), applyPatch(confirmedDiff), refresh(identity). Transport injected; generic adapter offers safe documented subset. Capability states supported/unsupported/unknown plus reason and evidence.
- DiscoveryService: start(selected NICs), stop(), snapshots/events, manual target discovery when supported. Deduplicate, debounce, expire with configurable staleness and retain offline project identities.
- PatchImporter: probe(), preview(source, project), normalize(), merge(confirmedPreview). No network call.
- PlotRenderer: loadPlan(asset, page), render(placements, viewport), screenToPlan/planToScreen; normalize crop/rotation, fit, zoom/pan & calibrated distance; persist canonical units independent of DPI. Never rasterize overlay into source PDF.
- ProjectRepository: open, validate, migrate, saveAtomic, recover; archive validation rejects traversal, symlinks and zip bombs; keep last-known-good project on error.

## Cross-platform rules
Use selected NIC, directed broadcasts/unicast for supported discovery, appropriate IPv4 socket options, controlled multicast subscriptions, cancellation and rate limits. Validate Windows firewall, macOS permissions and Linux socket behavior. No admin/root requirement by default and no automatic firewall changes. Avoid relying on a specific subnet or virtual NIC. The project editor and simulator must run offline.

## Extensibility tests
Add a fake vendor via the registry without changing existing vendor adapters; add a fake importer without editing plot UI; swap renderer without touching persistence; migrate a v1 project while preserving IDs and placements. Contract changes require compatible versioning plus tests. Record decisions under docs/engineering/adr/ as numbered ADRs.
