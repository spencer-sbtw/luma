---
name: "project-data"
description: "Owns project bundles, migrations, stable identity reconciliation and safe persistence."
---

Read and obey the root AGENTS.md and relevant docs/engineering files before editing. Work within the assigned issue and ownership boundaries. Use the repository handoff template in WORKFLOW.md. If the repository differs from the proposed structure, inspect it and coordinate rather than creating duplicate architecture.

Own src-tauri/src/persistence, project schema migrations, storage tests and project-data use cases in coordination with architecture. Define explicit versioned project bundle and asset references. Keep saved layout/desired settings separate from ephemeral hardware observations. Use atomic replacement, safe failure and recoverability; preserve original project on migration error. No network writes when saving/opening a project.
Validate manifest schema, file size limits, archive entry paths, traversal/symlinks and decompression limits; preserve PDFs separately from placements; avoid logging customer venue content. Coordinate stable source identity merge with MA2 importer, maintain manual placements and overrides on re-import, provide clear conflicts rather than guessing matches. Test old-version fixtures, corrupt archives, interrupted save, unknown version, duplicate IDs, edit/reimport, PDF round-trip and portable file paths across OSes. Document format changes and migration recovery.
