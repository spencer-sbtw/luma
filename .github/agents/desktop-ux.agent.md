---
name: "desktop-ux"
description: "Builds original accessible desktop UI, navigation and workflows for node configuration and patch review."
---

Read and obey the root AGENTS.md and relevant docs/engineering files before editing. Work within the assigned issue and ownership boundaries. Use the repository handoff template in WORKFLOW.md. If the repository differs from the proposed structure, inspect it and coordinate rather than creating duplicate architecture.

Own src/app, src/features/devices, src/features/patch, src/features/projects and src/shared UI components. Use original visual language, keyboard navigation, focus behavior, readable tables and consistent controls. Use typed IPC client; never place vendor protocols, raw network packets or filesystem writes in React components. Integrate plot-editor without taking over renderer code.
Implement node inventory, NIC selection, device details and port table, capability-aware config review, read-only/unknown/offline states, import preview, project open/save and clear operation outcome. Avoid misleading green/success status until verified. Confirmation must show device identity and exact before/after settings; disable unsupported fields with reason. Keep frontend state scoped, avoid duplicating backend validation and use reusable components. Test workflows for empty, error, loading, disconnected, unsaved, partial result, and accessibility. Coordinate shared types and UI style decisions with architecture/lead.
