# 0001 Local desktop host

Accepted for milestone 0.

## Context and decision

Offline venue work needs a native boundary around future network and file access.
Use Tauri 2 with a Rust core and a React webview in strict TypeScript on Windows,
macOS and Linux. The webview calls a narrow typed client. Rust commands delegate
to application services, which depend on domain types and injected interfaces.
Only a deterministic simulator is wired at startup. The simulator has no sockets,
file access or mutation interface.

## Alternatives and consequences

A browser-only deployment would require a separate service for native UDP.
Electron would add a bundled browser and a second privileged runtime alongside
the planned Rust core. Tauri uses system webviews, so platform-specific rendering
and installation prerequisites need independent testing. Keep PDF.js behind
the future plan rendering interface. Defer the overlay library and project
archive implementation until those features have representative test cases.

## Compatibility and verification

There is no prior application or stored project to migrate. Exercise the offline
command in Rust tests and the consuming shell in frontend tests. Check startup
with networking disconnected on each available target before claiming support.
