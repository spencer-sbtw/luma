# ADR 0014: Fixture visual metadata and plot visibility

## Decision

Fixture modes retain their complete physical DMX footprint and optional one-based pan, tilt and fine-byte offsets. Ordered pixel maps describe individual explicitly mapped colour/intensity cells relative to that footprint. MA2 modules expand only when instance patch offsets are known, non-overlapping and contained in a single universe. Virtual attributes consume no physical slots. Nonvisual devices are patchable when the physical footprint is known.

The plot projects received DMX values only. Pixel cells use an ordered logical grid rather than assumed physical geometry; pan/tilt indicators show normalized positions, not calibrated optical beam direction. Missing or stale frames are not presented as current output. GDTF geometry reference expansion is not inferred.

The v1 project manifest gains optional pixel maps and per-fixture `panInvert`, `tiltInvert`, `rotationDeg`, and `hiddenFromPlot` fields. Existing manifests without these fields retain previous behavior. An older app may reject manifests containing the new fields. Inversions and rotation are visual only; hiding never removes a patch, subscription, or stored PDF placement. Pixel offsets and rotation are validated by both native and web schemas. Reimport may enrich a compatible saved mode with additional verified visual mappings, without changing footprint or any existing mapped channel; conflicting definitions remain unchanged.

The independent marker-size sliders are UI view preferences, stored locally rather than changing physical plot geometry. PDF zoom increases to 20x while retaining the bounded raster budget.

## Consequences

No new output capability, fixture movement, or network/device configuration is introduced. Multi-break/cross-universe offsets and unknown footprints remain unresolved; actual fixture geometry and physical calibration require additional verified metadata. Existing placement coordinates and output safety remain unchanged.
