# ADR 0013 - Preserve the offline show and grid positions

## Context

A project must restore applied fixture profiles and patch, offline nodes, drawings and recorded scenes. Earlier builds saved the canonical patch while misleading notices described it as memory-only. Without a PDF, plot coordinates and offline-node addresses were not saved.

## Decision

Extend project V1 with optional bounded grid coordinates for fixtures and devices, an optional offline IPv4 address for devices and source identity for fixtures. Existing projects without these fields load as before. Retain the independent PDF placements, assets and scene archive. Older strict readers may reject a newer project rather than silently discard fields. Duplicate mode IDs are allowed across distinct types, not within one type.

Applied imports are saved even when a standalone profile has no instances. The import workflow explains the distinction and leads to Fixture patch to enter the address manually; no guessed patch is emitted. Pending invalid or unapplied edits block save with explicit feedback rather than silently disappearing. Runtime monitoring, uncommitted import previews, local credentials and live output arming are intentionally not stored as show data.

## Verification

Use synthetic project and UI round-trip tests. Do not send output or modify the user's actual project as part of QA.
