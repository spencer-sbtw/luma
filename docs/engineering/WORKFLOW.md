# Development and handoff workflow

## Before work
Lead defines one issue-sized change with outcome, non-goals, measurable acceptance criteria, interfaces, owned paths and reviewer. First inspect whether the relevant modules actually exist. For greenfield bootstrap, agree architecture and folder structure before parallel code. Shared DTOs, lockfiles, dependency manifests, migrations, CI and configuration are coordinated files, not parallel edit targets.

## During work
1. Reproduce or define expected behavior; write tests or fixtures.
2. Implement in the owning module. Dependencies are injected; mock or simulate devices. Change an interface only after lead and affected consumers agree on versioning.
3. Lint, typecheck, test. Test unknown/error/partial states, existing behavior and relevant platforms. Add focused regressions.
4. Record a user-facing changelog entry when applicable under CHANGELOG.md, and updates to support evidence/ADRs.
5. Return a handoff. Independent QA review and lead integration happen before commit/merge when required. Commit/push only within the user's authorization.

## Review checklist
- Scope minimal, module boundaries respected, no duplicated logic or hidden global state.
- Contract and versioning reviewed; old projects/imports still work.
- Network operations bounded, cancellable, validated and safe by default.
- Malformed packet/PDF/XML/archive paths handled without crashing or data loss.
- Unknown hardware capabilities not advertised as working.
- All relevant automated tests and actual commands reported; hardware evidence clearly separate.
- UI handles empty, offline, error, loading, unsupported, dirty and partial-success states.
- No accidental resource, generated file, credential, hardware trace or lockfile churn.

## Issue template
**Outcome:**  
**Acceptance criteria:**  
**Non-goals:**  
**Owner / allowed paths:**  
**Contracts / dependencies:**  
**Hardware / security risk:**  
**Test plan:**  
**Reviewer:**  

## Agent completion template
**Summary:**  
**Changed paths:**  
**Contracts/ADRs/changelog:**  
**Acceptance criteria status:**  
**Tests run / actual results:**  
**Tests not run and why:**  
**Hardware evidence / limitations:**  
**Outstanding risks and next action:**  

## Change routing examples
- New node brand: lead -> architecture if needed -> new vendor adapter + capability evidence -> QA hardware simulator -> UI only for generic capability display.
- Wrong MA2 universe: MA2 importer + domain contract review; regression import fixture; verify existing project mappings, no renderer rewrite.
- PDF scaling bug: plot editor; add transform round-trip tests across zoom/rotation; no network changes.
- Add export format: project-data/application service; keep vendor adapters untouched.
- Add live DMX or RDM writes: separate user-scoped milestone with informed safety design and test approval; not a side-effect of monitor/configure work.
