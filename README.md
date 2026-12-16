# Lighting application — coding agent starter pack

This pack configures coding agents for an original desktop DMX network manager and 2D lighting plot editor. It contains instructions, architecture and an initial roadmap, not application source or working hardware integrations.

## Install
Extract the contents of this folder (including hidden folders) into the root of a new or existing Git repository. Do not overwrite existing AGENTS.md, .github/copilot-instructions.md, agent or engineering files in an existing repository without reviewing/merging them. Commit reviewed configuration with the project. No special model setting, credentials or agent concurrency limits are hardcoded.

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
| ma2-import | grandMA2 XML fixtures, patch normalization and merge preview |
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
