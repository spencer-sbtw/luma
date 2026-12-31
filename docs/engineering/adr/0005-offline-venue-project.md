# 0005 Offline venue project bundle

**Status:** Proposed; lead approval required before implementation.  
**Scope:** One offline, PDF-centered project format and its v1 domain/command boundary. This does not change `workspace_v1`, session-only patch/import behavior, or any shared implementation types.

## Context

The current `workspace_v1` is a demo inventory, the fixture plot uses session-relative percentages, and show/dmXLAN imports are reviewed into session state. There is no saved venue plan or on-disk project format. The roadmap assigns persistence, multi-page PDF plans and placement restoration to M2. A project must therefore preserve document and entity identity without turning observed node state into desired state or implying that logical patch data proves physical cabling.

## Decision

Use a single portable `.luma` file: a ZIP container with a UTF-8 `manifest.json` and PDF members named `assets/<asset-uuid>.pdf`. All members use ZIP's stored method (no deflate); PDF files are already compressed internally, so this avoids needless work and a decompression-ratio attack surface. Reuse the Rust `zip` crate already present in the current worktree. No new runtime or platform-specific storage dependency is part of this decision. The file is local/offline and contains its own PDF bytes; it has no external asset paths.

The exact manifest and JSON-compatible DTO are:

```ts
type Id = string; // lowercase UUIDv4

type ProtocolAddressV1 =
  | { kind: "sacn"; universe: number }        // integer 1..63999
  | { kind: "artnet"; portAddress: number }; // integer 0..32767

interface PdfAssetV1 {
  id: Id;
  fileName: string;      // display-only basename, not a path
  byteLength: number;    // positive integer; must equal member length
}

interface PlanPageV1 {
  id: Id;                // generated once and persisted
  assetId: Id;
  pageIndex: number;     // zero-based PDF page index
}

type FixtureAttributeV1 =
  | "intensity" | "red" | "green" | "blue" | "white" | "amber";

interface FixtureModeV1 {
  id: string;
  name: string;
  footprint: number;    // integer 1..512
  channels: Partial<Record<FixtureAttributeV1, number>>; // one-based slots
}

interface FixtureTypeV1 {
  id: string;
  name: string;
  modes: FixtureModeV1[];
}

interface PatchBreakV1 {
  id: Id;
  breakNumber: number;  // integer >= 1; unique within fixture
  address: number;      // one-based DMX slot 1..512
  footprint: number;    // integer 1..512; consumed slots for this break
  protocolAddress: ProtocolAddressV1;
}

interface FixtureV1 {
  id: Id;
  name: string;
  typeId: string;
  modeId: string;
  patchBreaks: PatchBreakV1[]; // empty is valid for unpatched fixtures
}

interface DevicePortV1 {
  number: number;       // physical, one-based integer 1..65535
  direction: "input" | "output" | "unknown";
  binding?: ProtocolAddressV1;
}

interface DeviceV1 {
  id: Id;
  name: string;
  vendor?: string;
  model?: string;
  ports: DevicePortV1[];
}

interface PlacementV1 {
  target: { kind: "fixture" | "device"; id: Id };
  pageId: Id;
  x: number;            // normalized 0..1, left to right
  y: number;            // normalized 0..1, top to bottom
  rotationDeg: number;  // clockwise, normalized to [0, 360)
}

interface LogicalAssociationV1 {
  id: Id;
  fixtureId: Id;
  breakId: Id;
  deviceId: Id;
  portNumber: number;
  kind: "logical";
  note?: string;
}

interface ProjectV1 {
  schemaVersion: 1;
  id: Id;
  name: string;
  pdfAssets: PdfAssetV1[];
  pages: PlanPageV1[];
  fixtureTypes: FixtureTypeV1[];
  fixtures: FixtureV1[];
  devices: DeviceV1[];
  placements: PlacementV1[];
  associations: LogicalAssociationV1[];
}

interface ProjectManifestV1 {
  version: 1;           // bundle manifest contract version
  project: ProjectV1;   // project schema version is independently versioned
}
```

Port identity is the pair `(deviceId, number)`; physical port numbers are one-based. IDs remain unchanged when names, addresses, page ordering or display labels change. A page ID is not calculated from a filename or page index: it is assigned when that PDF is added and remains stable when saved/reopened. Importing the same PDF again creates new asset/page IDs unless the user explicitly replaces an existing asset and preserves its page mapping. Existing project entities are not reconciled by name, IP or content.

Placement coordinates are fractions of the displayed PDF page crop box after applying the PDF's page rotation, with origin at its top-left. They are independent of screen pixels, device DPI and PDF points; rotation is clockwise degrees. Convert renderer coordinates at the plot-editor boundary only. Do not persist calibration, source XYZ or viewport transforms in v1.

### Validation invariants

- Parse strict objects: reject unknown fields, wrong versions, malformed UUIDs, duplicate IDs and invalid references. All UUID IDs are unique project-wide; type/mode string IDs are nonblank, at most 512 code points and unique in their collection. Names are nonblank and at most 64 Unicode code points; user-facing optional text is bounded to 1024 code points.
- Require unique asset/page/entity IDs; every page references one asset and a valid zero-based page index, and each placement refers to an existing page and fixture/device. An entity has at most one placement; unplaced entities are valid.
- Validate PDF page count/index when an asset is added or opened. The referenced archive member must exist, be a regular stored entry, and match the declared byte length and ZIP CRC.
- Require unique type/mode IDs and valid mode references. Channel slots are one-based, within the mode footprint; patch-break footprints are 1..512 and ranges must fit slots 1..512. Patch break IDs and break numbers are unique within a fixture.
- Protocol ranges are as stated in `ProtocolAddressV1`. An output port may have one binding; input/unknown ports cannot have one. Port numbers are unique per device and in 1..65535.
- A logical association is explicit saved intent, not an inference: its break must belong to the named fixture, its port must be an output with a binding, and the port binding must exactly equal the break's protocol address. Repeated associations are rejected. This records a logical route only; it never claims cable identity or continuity.
- Coordinates must be finite and within `[0, 1]`; rotation must be finite and in `[0, 360)`. Patch overlaps on the same protocol address are validation errors in v1; do not silently resolve them.
- Do not save observed IP, last-seen/health, discovery data, packet samples, runtime settings or a command to apply device configuration. A device record is project identity/label/port description only.

### Bundle limits and untrusted input

V1 accepts at most 32 PDF assets, 512 pages, 512 fixture types, 512 modes total, 512 fixtures, 512 devices, 64 ports per device, 32 patch breaks per fixture, 768 placements and 8192 associations; the manifest is at most 4 MiB, each PDF at most 256 MiB and the total archive at most 512 MiB. Builds with the older 256-fixture limit cannot open projects saved above that limit; the file structure is unchanged. Check archive and declared/uncompressed sizes before allocation; reject excess rather than truncate. Accept only `manifest.json` and the exact `assets/<lowercase-uuid>.pdf` entries referenced by the manifest. Require ZIP's stored method for every entry; reject duplicate, encrypted, directory, symlink, absolute, traversal, unexpected or unreferenced entries. Never extract archive paths to disk. ZIP CRC is corruption detection, not authenticity or a security signature. `fileName` must be a basename without separators or control characters.

Treat every PDF as hostile content. Validate bounded input before handing local bytes to the PDF renderer; disable PDF JavaScript, launch actions and external resource resolution. External links remain inert and are never followed automatically. Opening/importing a project performs only local reads and validation: no discovery, sockets, network requests, device writes, output, or runtime-setting changes. PDF parsing failures are typed errors; they must not partially replace the active project.

### Commands and typed results

Command names are versioned independently from manifest and project versions. The native side owns the file picker, filesystem and current save location; neither UI components nor DTOs carry ambient filesystem paths. PDF bytes remain an asset-store payload, addressed by asset ID, rather than being embedded in JSON. The PDF importer and plot renderer use the same local-only asset source.

```ts
type ProjectErrorCodeV1 =
  | "IO"
  | "INVALID_ARCHIVE"
  | "INVALID_MANIFEST"
  | "UNSUPPORTED_VERSION"
  | "LIMIT_EXCEEDED"
  | "ASSET_MISSING"
  | "ASSET_CORRUPT"
  | "INVALID_PDF"
  | "PROJECT_INVALID"
  | "ASSET_UNAVAILABLE"
  | "WRITE_FAILED";

interface ProjectErrorV1 {
  code: ProjectErrorCodeV1;
  message: string; // safe, actionable, bounded; no raw OS path or archive data
  issues?: Array<{ path: string; code: string; message: string }>;
}

type FileCommandResultV1<T> =
  | { status: "ok"; value: T }
  | { status: "cancelled" }
  | { status: "error"; error: ProjectErrorV1 };

interface ProjectCommandsV1 {
  import_pdf_v1(): Promise<FileCommandResultV1<{
    asset: PdfAssetV1;
    pages: PlanPageV1[];
  }>>;
  open_project_v1(): Promise<FileCommandResultV1<{ project: ProjectV1 }>>;
  new_show_v1(allowDiscard: boolean): Promise<void>;
  read_project_pdf_v1(input: { assetId: Id }): Promise<Uint8Array>; // binary IPC; rejection is ProjectErrorV1
  save_project_v1(input: { project: ProjectV1 }): Promise<FileCommandResultV1<{
    fileName: string;
  }>>;
  export_project_v1(input: { project: ProjectV1 }): Promise<FileCommandResultV1<{
    fileName: string;
  }>>;
}
```

`import_pdf_v1` stages a selected local PDF in the active project asset store and returns its stable asset/page references; it does not change project state until the UI accepts those references. `open_project_v1` validates the complete bundle before returning it and changes the native asset store/current save location only on success. `read_project_pdf_v1` returns only a validated referenced asset's bytes from that local store using Tauri's binary IPC response (not a JSON number array); its IPC rejection is decoded as `ProjectErrorV1`. `save_project_v1` writes to the current project location, or opens Save As if there is none; success updates the current location. `export_project_v1` always chooses a destination and does not change the current save location or project state. Cancellation is a normal result and leaves state and files unchanged. File > New Show clears the current native asset store, scene library and save location, and forgets the recent-project pointer without deleting the archive. It refuses active recording or playback and rejects unconfirmed unsaved scene changes; a successful reset always disarms output. The UI starts a distinct untitled project and the next save opens Save As.

Validate the full project and all referenced staged assets before writing. Write a sibling temporary bundle, flush it, and replace the destination without truncating the last known-good file; preserve/recover the previous file if replacement fails. An error leaves active in-memory state, current location and prior destination unchanged. Opening an invalid or future-version file leaves the current project unchanged. Return structured validation issues for `PROJECT_INVALID`; use other codes for file/format/asset failures. Never expose raw paths or untrusted parser text in error messages.

### Consumer contracts

- **project-data** owns `ProjectV1`, `ProjectManifestV1`, strict validation, the asset store and all `ProjectCommandsV1` operations. Persist only the DTO above plus referenced PDF bytes; keep save location and staging data runtime-only. On successful open, return a fully validated project; on any failed operation preserve the previous project/file state.
- **plot-editor** receives the selected page and project placements, plus this injected asset boundary; it does not read paths, parse the archive, or persist screen coordinates:

  ```ts
  interface PlotAssetSourceV1 {
    readPdf(assetId: Id): Promise<Uint8Array>;
  }

  interface PlotEditorInputV1 {
    page: PlanPageV1;
    placements: readonly PlacementV1[]; // entries for pageId only
    assets: PlotAssetSourceV1;
    onPlacementsChanged(next: PlacementV1[]): void;
  }
  ```

  The plot editor emits the complete updated placement set for the selected page, using normalized page coordinates and existing target/page IDs. The host validates and stores the result in `ProjectV1`; renderer zoom, pan, pixels and PDF raster data never enter the manifest.
- **desktop-ux** depends only on `ProjectCommandsV1` and `ProjectV1`. It owns dirty-state prompts and user-visible open/save/export/cancel/error flows, but does not choose file paths itself, mutate asset bytes, infer node identity, or turn matching universes into associations. A failed open does not replace the displayed project.
- **QA-release** uses the exact DTO and result unions above as the fixture/contract boundary. It verifies schema rejection, identity/coordinate round-trips, asset integrity, no-side-effect loading, all command outcomes and replacement recovery. It also confirms alternative `PlotAssetSourceV1` implementations can be injected without changing project-data or desktop-ux; run the offline workflow on each supported desktop OS and report unavailable platform evidence explicitly.

### Compatibility, alternatives and verification

There is no saved venue-project file to migrate. `workspace_v1`, manual patch state and reviewed session imports remain as-is; do not silently reinterpret them as this format. Future project schema revisions require explicit forward migration fixtures that preserve project, asset, page, fixture, device and placement IDs. A future schema is rejected without modifying state. This ADR adds no vendor-adapter or show-importer contract: their current injected interfaces and UI independence remain unchanged and continue to be covered by their own contract tests.

A folder bundle would expose multi-file partial-save/copy hazards and make a portable handoff less reliable. A custom binary format adds needless code. A single ZIP is portable across Windows, Linux and macOS and the `zip` crate is already used by the current MVR importer. ZIP's extraction risks are avoided by reading a strict fixed entry set without extraction. No PDF engine or UI renderer is selected by this ADR.

Before implementation approval, project-data must test malformed/oversized archives, bad CRCs, missing/duplicate/unreferenced assets, invalid PDFs, cancellation, save replacement failures, and unchanged prior files/state after every failed operation. Plot-editor must test page ID stability and coordinate round trips at different page sizes, rotations and viewport zooms. Contract tests must prove a fake asset source and renderer can be injected without UI or persistence changes. QA-release must exercise offline open/save/export and malformed files on Windows/Linux/macOS; no hardware is needed.
