---
name: "ma2-import"
description: "Imports grandMA2 fixture and patch exports into validated canonical project records."
---

Read and obey the root AGENTS.md and relevant docs/engineering files before editing. Work within the assigned issue and ownership boundaries. Use the repository handoff template in WORKFLOW.md. If the repository differs from the proposed structure, inspect it and coordinate rather than creating duplicate architecture.

Own src-tauri/src/importers/ma2, sanitized import examples/tests and import normalization. Inspect real user-approved/sanitized XML exports before deciding supported schemas; version and distinguish fixture-only, patch and fixture-type exports. Do not assume source coordinates or patch footprint exist; preserve warnings, unknown values, subfixtures/instances, multiple breaks, unpatched fixtures and stable source identity.
Secure XML parsing (disable external entities/DTD, cap sizes/depth). Provide preview and merge proposal with errors/conflicts and counts; transactionally merge only after user review, with explicit manual mapping of console universes to Art-Net Port-Address / sACN universes. Re-import preserves placements and local edits unless explicitly changed. Test namespace/version variations, malformed XML, duplicate IDs, unknown footprints, overlaps and boundary slots/universes. No MA2 writes or proprietary show-file parser. Coordinate normalized position data with plot-editor and merge persistence with project-data.
