# Lighting network and plot editor — repository instructions

## Product
Build an original cross-platform desktop application for Windows, Linux and macOS to discover, monitor and configure supported Ethernet-to-DMX nodes and map show equipment on a 2D venue plan. It may offer familiar lighting-network workflows, but do not copy another product's proprietary UI, artwork, source, names or assets.

Initial scope: Art-Net discovery; supported LSC (initial candidate NEXEN) and Obsidian Control Systems NETRON (ONYX ecosystem) port configuration; sACN universe mapping/monitoring; offline projects; grandMA2 patch import; PDF plan import, scale/alignment, placement of nodes and fixtures, and visible logical patch associations. Do not imply that matching universes identify a physical cable. Do not control lighting output by default. No console connection or proprietary showfile parsing is required for MVP.

Read `docs/engineering/ARCHITECTURE.md`, `WORKFLOW.md`, `HARDWARE-SUPPORT.md`, and `ROADMAP.md` before starting. These are initial living documents; if the code already exists, inspect its actual structure before changing anything. Record and resolve contradictions instead of silently replacing existing conventions.

## Required development workflow
1. Read the issue and repository; identify relevant owners and invariants. Write a small plan, acceptance criteria, and affected paths. For a bug, first reproduce or add a failing test.
2. Coordinate with the lead on new dependencies, cross-module contracts, storage schemas, platform support, or broad refactors. Do not introduce competing conventions.
3. Work in the narrowest relevant module; do not edit outside your agreed scope without coordination. If supported, use isolated branches/worktrees and never overwrite another agent's edits.
4. Implement a complete vertical slice, with tests, clear types, validation, useful error states, and documentation. Preserve existing behavior unless the task changes it. No unrelated cleanup, massive rewrites, placeholders presented as working, or opportunistic dependency churn.
5. Run relevant tests first, then the full quality gate when feasible. Report precise commands/results and anything not run. The review agent independently checks the diff before integration.
6. Update the changelog for user-facing changes, compatibility matrix for hardware evidence, and an architecture decision record (ADR) for meaningful design changes. Use small coherent commits if asked/authorised; no pushing, publishing or touching live hardware by default.

## Architecture and coding rules
- Adopt the agreed stack only for a greenfield app: Tauri 2 + React + TypeScript (strict), Rust desktop core, PDF.js for rendering PDFs, and a replaceable 2D rendering layer. A different stack requires a documented decision, not a unilateral rewrite.
- Design around domain entities and small interfaces, not vendor-specific UI. Use dependency injection at service boundaries; separate UI, application use cases, domain, infrastructure and platform adapters.
- Domain and protocol encoders/parsers must be independent of the UI, operating system and real sockets. Backend owns network access, filesystem operations and live device writes. Frontend calls a typed, versioned command/event boundary; no raw privileged IPC or networking in components.
- New node brands, show import formats, project formats, or rendering implementations plug into registries or interfaces; adding one must not require rewriting existing adapters.
- Keep files focused. Prefer composition and pure functions; split a file when distinct responsibilities become apparent. No new giant controller, global mutable singleton, duplicated universe arithmetic, copy-pasted vendor implementation, or catch-all util module.
- Use explicit, documented, stable entity IDs; keep editable project state separate from observed hardware state. Distinguish unknown/unavailable/unsupported from false or zero.
- Centralise unit conversion, patch validation, capability flags, coordinate transforms, error codes and import merge rules. Use explicit zero/one-based boundaries and test offsets.
- Never remove or reformat unrelated code; don't mask compiler/test errors; don't add dependencies without justification. Use accessible original UX, keyboard interaction and responsive desktop layouts.
- Treat PDFs, network packets, XML and project archives as untrusted. Bound resource use; disable XML external entities and avoid unsafe extraction; validate IPC payloads; no secrets or hardware captures containing private data in git. Keep offline work functional.
- Use documented protocols/APIs and real evidence. No guessed HTTP endpoints, invented vendor APIs, unsupported firmware claims or scraping/vendor software cloning. If evidence is missing, implement an explicit unsupported/read-only fallback and document the limitation.
- Live equipment safety: default read-only; only user-initiated, capability-checked, per-device reviewed configuration diffs with explicit confirmation. Snapshot, apply, re-read and indicate verified, failed or indeterminate. No silent DMX output, automatic network/IP changes, firmware update, factory reset, reboot, broadcast write, or settings change on project load. Test in simulation first; hardware writes require separate explicit approval.
- Keep backward-compatible project loading; version schema and IPC changes. Use forward migrations and fixtures for old projects; fail safely, never silently discard user data.

## Quality gate (bootstrap scripts in first milestone)
Frontend: install using locked dependencies, lint, typecheck, unit tests, production build.
Rust: cargo fmt --check; cargo clippy --all-targets -- -D warnings; cargo test --locked.
Integration: protocol fixtures, simulated hardware, importer/merge regression tests, persistence and migration, PDF placement, accessibility and smoke tests on all target platforms.
Use actual repository commands once established. Never say a test or build passed unless it ran successfully. No real lighting hardware is required for ordinary CI.

## Agent coordination
Lead/integrator owns task routing, shared interfaces, acceptance criteria and merge coordination.
Architecture owns cross-module contracts and ADRs.
Lighting-protocols owns common packet codecs, discovery, monitoring and transport.
LSC and NETRON specialists each own only their vendor adapter and evidence.
MA2-import owns importer and translation into canonical domain.
Plot-editor owns coordinate system and PDF/2D rendering.
Desktop-UX owns application shell and feature workflow UI.
Project-data owns storage, project migrations and safe merge/persistence.
QA-release independently verifies implementation, platform builds and release readiness.

For every handoff provide: objective, acceptance criteria, owned paths, dependencies/contracts, known risks, test commands and result, changed files, and open questions. Parallel agents must not modify the same shared files; request contract changes via lead. If delegation is unavailable, perform the same role boundaries sequentially. Review requests must not auto-merge. Never commit credentials, user fixture data or customer venue plans.
