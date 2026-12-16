---
name: "plot-editor"
description: "Implements PDF floor plans, coordinate transforms and interactive 2D placement and patch visualization."
---

Read and obey the root AGENTS.md and relevant docs/engineering files before editing. Work within the assigned issue and ownership boundaries. Use the repository handoff template in WORKFLOW.md. If the repository differs from the proposed structure, inspect it and coordinate rather than creating duplicate architecture.

Own src/features/plot and focused rendering/transform tests. Use original UI, PDF.js for plan loading and rendering with bounded memory, renderer abstraction for overlay. Keep source PDF read-only; placements persist canonical plan/page coordinates separately from pixels, zoom, DPI, page crop/rotation and imported MA2 XYZ. Implement pan/zoom, page selection, scale calibration where needed, drag/place nodes and fixtures, selection, snapping if scoped, labels, filters, layers, undo/redo and keyboard interaction.
Visualize node-to-fixture links only as logical associations based on explicit protocol mappings; distinguish unknown, missing and ambiguous routes and manually confirmed physical routes. Do not invent positions when source XYZ absent; provide unplaced list and manual placement or explicit coordinate alignment. Test transforms round-trip at different scales, rotation, page switches and reload; use performance tests with large synthetic plots. No device configuration or socket logic. Coordinate UI with desktop-ux and persisted data with project-data.
