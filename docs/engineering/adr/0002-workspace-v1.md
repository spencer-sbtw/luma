# 0002 Offline workspace contract

Accepted for milestone 0.

## Context and decision

The argument-free `workspace_v1` command returns the initial offline view.
The envelope version and project schema version both start at integer 1.
The project contains only its schema version, permanent ID and name. Runtime
node observations live beside the project and are never persisted. A node
reports a permanent ID, name and simulated physical port count. No port
bindings, output, cable routes or vendor capability are implied.

The demo project and simulated node use fixed lowercase UUIDv4 identifiers.
Renaming an entity leaves its ID unchanged. Separate inventory entries require
distinct IDs. Names are nonblank and limited to 64 characters. Version 1 limits
the simulation to 256 rows with port counts from 1 through 65535. These bounds
apply to the demo contract only. A future inventory API needs explicit unknown
states for real hardware.

## Alternatives, compatibility and verification

Embedding observations in the project would couple saved state to transient
hardware. A separate inventory service allows offline tests with no devices.
The UI rejects malformed and future versions before rendering. Rust and
TypeScript tests share a deterministic example and JSON Schema in `contracts/`.
Rust derives the schema using Schemars, with documentation and numeric format
annotations removed. TypeScript derives its type from a Zod validator, whose
exported schema must match after normalizing literal versions to integer
bounds. This avoids runtime compilation of JSON Schema in the webview.
Check unique node IDs in the parser since uniqueness by one field cannot be
expressed by the array's standard JSON Schema constraints. Extend the
strict envelope through a new command version. Future stored schema revisions
require forward migrations with fixtures preserving IDs. There is no prior
on-disk format, and archive access is deferred to milestone 2.
