# Luma

Luma is a desktop lighting network and plot editor in development. It opens on a venue plan with an empty patch. Use **File → Import → PDF plan** to put a PDF behind the fixtures. **File → Import** also opens MA2 XML, MVR, GDTF and dmXLAN review. **Edit** creates fixtures or focuses the patch. **View** toggles the patch and opens node lists and release notes. Save the project to retain fixture profiles and applied patch, node settings and addresses, blank-grid positions, PDF pages and placements, and completed scene recordings.

**MA2 patch-only exports:** A fixture-layer XML export may contain hundreds of patch rows but zero embedded fixture definitions. In the import preview, choose **Use source universe numbers** only if those numbers match the intended sACN universes, or map each source universe individually. Match each unresolved MA2 type to the exact mode of a registered project fixture or browse the offline Open Fixture Library. If a custom model is absent from the library, use **Choose fixture type files (bulk)** to select all its MA2 fixture-type XML or GDTF files in one go. You can do this while the patch preview is open: review file results, then match the newly staged modes and apply everything together. Select the mapped fixtures and apply, then save the project. Unpatched, ambiguous, cross-universe or unmapped fixtures are not silently invented or added.

## Scene recorder and browser

Open **Scenes → Browser access** to find the local URL and token. The [scene and API guide](docs/SCENES.md) covers recording, output priority, pause, looping, authorization and limitations. Scene recording and playback are desktop-only in the right sidebar; the browser is a read-only venue monitor. Completed takes are included when you save a project; reopening never arms output.

## Open Fixture Library

In the desktop app, open **Edit → Fixture library**. Search by manufacturer and model, pick the exact DMX mode, then select **Add mode to project**. Use **Fixture patch** to choose the new profile and set a universe and address. The project keeps the chosen mode offline. The library skips dynamic or ambiguous modes and maps only straightforward dimmer and additive colour attributes; always compare the footprint against the real fixture. [Source and limits](docs/engineering/adr/0008-offline-fixture-library.md).

## Try the fixture view

1. Enter a name, choose a generic profile and mode, and compare the displayed channel order with the fixture manual. Enter the sACN universe (1–63999) and first DMX slot (1–512). Use **Add fixture**. The editor checks for overlapping footprints and invalid addresses. Use **+ New** for the next fixture.
2. Drag a marker or focus it and use the arrow keys. Select the fixture to edit its patch without changing its position. The surface is a relative layout with up to 512 fixtures. It has no physical scale or cable information.
3. Luma automatically listens for unicast sACN on all local IPv4 interfaces (`0.0.0.0:5568`), including with an empty patch. Send to the computer’s receiving IPv4 address. The lowest 16 distinct patched universes update automatically. In **sACN preview → Receive mode**, choose **Multicast + unicast** to join the monitored universes on the OS default multicast interface. The mode also applies to the fixture plot for this session. Bind and read failures retry every two seconds. Close Luma to stop reception.

The live plot and **Auto** preview display the highest-priority active sender per universe; equal priority goes to the earliest active sender. The preview lists up to eight senders with name, IP and priority, and supports pinning a sender without affecting the plot or scene recording. There is no same-priority merging, sACN Preview Data packet support, or synchronized playback. A marker reads **Missing** before data or after termination, **Partial** for short frames and **Stale** after 2.5 seconds. The percentage shows master intensity or peak RGB when a mode lacks a master. White and amber are approximated on screen. The monitor never sends DMX. Scene playback requires explicit output arming and a separate play request.

**Compare versions offline** accepts a pasted notice such as `{"version":"0.1.0","notes":"Example only"}`. It compares stable version numbers locally and displays plain text. Treat results as unverified. There is no remote feed, installer or LAN web server. See the [backlog](docs/engineering/BACKLOG.md).

## Select and arrange items

On the desktop venue plan, Shift-click, Ctrl-click or Command-click markers to add or remove them from a selection. Drag a box on the blank grid or Shift-drag on a PDF. Ctrl-drag or Command-drag adds a box to the selection. Dragging the PDF normally pans it. Scroll to zoom. The visible region sharpens after movement stops, using the original PDF data.

Drag a selected node or fixture to move the whole selection. Use the arrow keys to nudge it or Shift with an arrow for a larger step. With focus in the plan, Ctrl+A or Command+A selects the current page and Escape clears the selection.

Right-click a selected marker or use **Arrange**. Align left, right, top, bottom or center by the marker anchors. Spread three or more horizontally or vertically to space their centers evenly between the two outermost items. Shift+F10 opens the menu from a selected marker. Escape closes the menu without changing the selection.

## Plot and configure nodes

Use **Edit → New node** or import a reviewed dmXLAN selection. Select a labelled dot on the grid or PDF to open the node patch. Drag it or use the arrow keys to move it. Use **Edit → Edit nodes** to reach the node selector. Set the name, model, port direction and logical output binding, then **Apply changes**. Unapplied drafts remain available while switching markers. The desktop never writes these settings to hardware.

Node settings and blank-grid positions are stored in the project. **File → Import → PDF plan** places existing grid markers on the first imported page, preserving their relative positions. Save the project to retain PDF placements.

### Import dmXLAN nodes

Under **File → Import → dmXLAN**, choose **Choose dmXLAN file** and select a UTF-8 XML `.dxl` project with file version 4.0 (up to 2 MiB). Review the name, address, model, label, source coordinates and primary port bindings. Expand each node to see raw values and unsupported details. Select eligible entries, then **Add selected**. **Undo last import** restores the previous inventory.

Imported IP addresses are stored as offline project metadata. The raw import review is not part of the showfile. Relative source coordinates are fitted to the plan, with automatic placement for missing or coincident positions. Supported sACN outputs become logical project bindings. Unverified Art-Net IDs stay unresolved. Duplicate names or addresses block additions. Check renamed or readdressed devices manually. See [format support and limitations](docs/engineering/adr/0004-dmxlan-import.md).

## Local development

Use Node 22.22 or later in the 22 series, npm, stable Rust with clippy and rustfmt, and Tauri 2 platform prerequisites. Windows needs MSVC C++ Build Tools, a Windows SDK and WebView2. macOS needs Xcode command line tools. On Ubuntu 24.04 use the WebKitGTK 4.1 development packages listed in [.github/workflows/quality.yml](.github/workflows/quality.yml).

```sh
npm ci --ignore-scripts
npm run tauri -- dev
```

The first build needs access to package registries. Development uses loopback port 1420. The desktop host supplies the project through IPC. The built-in browser console uses the desktop's HTTP server. Vite alone has no desktop monitor API. For a local executable with embedded assets, run `npm run tauri -- build --no-bundle -- --locked`. Disconnect networking and launch `src-tauri/target/release/luma` (Windows adds `.exe`). Expect **Untitled project**, **sACN Listening** when UDP 5568 is available, and **Stage left** with four ports under **View → Simulated nodes**.

## Verification

```sh
npm run check
cd src-tauri
cargo fmt --check
cargo clippy --locked --all-targets -- -D warnings
cargo test --locked
```

The frontend gate runs lint, strict type checking, Vitest and a production build. The Rust core can also be tested without desktop dependencies using `cargo test --locked --no-default-features` from `src-tauri`. CI builds a separate debug executable with the smoke feature and VITE_SMOKE=1. The startup test waits up to 45 seconds for the embedded UI to display the simulated row, add an offline fixture and report success through IPC. Normal builds omit that command.

See the [stack decision](docs/engineering/adr/0001-desktop-stack.md), [workspace contract](docs/engineering/adr/0002-workspace-v1.md), [fixture view decision](docs/engineering/adr/0003-fixture-view.md) and [roadmap](docs/engineering/ROADMAP.md).

## Agent configuration

- Codex: reads AGENTS.md; project-scoped custom agents are in .codex/agents/*.toml. Start a new coding session from the repository.
- GitHub Copilot: repository-wide guidance is .github/copilot-instructions.md and profiles are .github/agents/*.agent.md. Select the lead-integrator custom agent in a client that supports custom agents. Refresh/reopen the workspace if profiles do not appear.
- Both contain the same role instructions; only wrapper syntax differs. Feature availability and delegation vary by client. Use one main orchestrator per task; running both in the same working tree concurrently risks conflicting edits.

Agent format references:
- https://learn.chatgpt.com/docs/agent-configuration/subagents
- https://docs.github.com/en/copilot/reference/custom-agents-configuration

## Suggested initial prompt (use with lead-integrator)
> Read AGENTS.md and docs/engineering. Use the specialist agents where your client supports delegation; otherwise perform each responsibility sequentially. Implement milestone 0 only: inspect the repository, propose an ADR for the desktop stack, bootstrap the modular Tauri/Rust and React/TypeScript application for Windows, Linux and macOS, establish typed IPC and canonical domain contracts, set up tests/CI, and a simulated node. Agree shared interfaces before parallel implementation. Keep all live hardware traffic read-only by default. Produce a runnable empty shell and deterministic test suite; do not implement unsupported vendor configuration, push changes, publish, or contact any live hardware. Report test results and remaining work.

## Roles
| Agent | Responsibility |
|---|---|
| lead-integrator | Slices work, directs specialist agents and integrates reviewed changes |
| architecture | Contracts, dependency boundaries, ADRs |
| lighting-protocols | Art-Net, sACN monitoring, socket abstraction and discovery |
| lsc-node | LSC model/firmware-specific adapter |
| netron-node | Obsidian NETRON model/firmware-specific adapter |
| ma2-import | Show File Import role for grandMA2 exports, dmXLAN XML and reviewed import previews |
| plot-editor | PDF plans, interactive 2D equipment placement, logical routes |
| desktop-ux | Desktop shell and capability-aware workflows |
| project-data | Local portable projects, IDs, migrations and reliable save/open |
| qa-release | Independent review, simulations, testing and packaging |

## Key decisions to verify before feature coding
- Which LSC and NETRON models and firmware you own.
- Collect sanitized MA2 XML patch exports, ideally with positions and multi-instance fixtures.
- Confirm desired universe numbering/mapping conventions, plan calibration and project file requirements.
- Confirm hardware writes only against a safe lab setup. Device-specific API availability is unknown; do not promise all manufacturer configuration features.
- Proposed stack is a maintainability baseline, not an implemented or benchmarked solution.

Start with the roadmap rather than asking the agents to build everything in a single prompt. Specs and tests establish the shared contract so new agents can safely modify the app later.
