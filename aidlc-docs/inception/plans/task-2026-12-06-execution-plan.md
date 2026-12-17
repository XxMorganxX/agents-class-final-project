# Execution Plan: Bound Prediction Result IPC Input

## Context

- **Initially approved request:** Enforce the existing configured actual-result size limit at the `card:addActualResult` IPC boundary.
- **Scope amendments:** CI with a fixed fast-check seed and the tightly related C6 hook deadline correction were selected as a pragmatic fallback after blocking findings; these amendments have not yet received team approval.
- **Existing system:** The prototype already implements all core components. This incremental task changes C2 Shared Schemas in U1a; it does not restart or replace the prototype.
- **Prior context:** The approved requirements, application design, unit map, and `tasks/spike-prototype.md` provide the relevant product and codebase context.
- **Requirements:** `inception/requirements/task-2026-12-06-bounded-prediction-result.md` supplements FR-5.3 and NFR-5.6 without changing them.

## Impact and Risk

- **User-facing change:** No change for valid prediction results. Oversized results are rejected at the IPC boundary. The hook remains best-effort and exits sooner when its local server stalls, as required by US-07.
- **Code and test scope:** The C2 IPC schema and property tests; Vitest's shared test setup; a GitHub Actions workflow for the existing unit/property suite; and a narrowly related C6 hook-timeout correction required to keep that suite's existing US-07 under-200 ms check green.
- **Data model/API changes:** None; the request shape and channel remain unchanged.
- **NFR impact:** Enforces the existing schema-validation requirement earlier.
- **Risk:** Low to moderate. The configured limit and downstream validation already exist. The lower hook deadline favors not blocking Claude Code and may drop events if Pi's local server does not acknowledge them promptly; no dependency or secret changes.
- **Rollback:** Revert the schema constraint and its focused tests.

## Workflow Visualization

```mermaid
flowchart TD
    Start(["Bounded IPC task"])
    Requirements["Requirements Analysis: approved"]
    Planning["Workflow Planning: approved"]
    Functional["Functional Design: skip"]
    NFR["NFR Requirements and Design: skip"]
    Infrastructure["Infrastructure Design: skip"]
    CodePlan["Code Generation Planning: execute for U1a"]
    Code["Code Generation: execute"]
    Tests["Build and Test: execute"]
    End(["Task verified"])

    Start --> Requirements --> Planning --> CodePlan --> Code --> Tests --> End
    Planning -.-> Functional
    Planning -.-> NFR
    Planning -.-> Infrastructure
```

### Text Alternative

Requirements Analysis and Workflow Planning are approved. The original U1a code-generation plan was approved. Its implementation now also contains CI and a hook deadline correction selected as a pragmatic fallback; team review of those scope amendments is pending. Functional Design, NFR Requirements, NFR Design, and Infrastructure Design are skipped for this isolated contract change. Build and Test is complete, and the work was merged on 2026-12-09 at the user's request (see `audit.md`). Operations remains a placeholder.

## Stages

### Inception

- [x] Workspace Detection and prior-context review
- [x] Requirements Analysis; task scope approved
- [x] Workflow Planning approval (2026-12-07)

### Construction

- [-] Functional Design — **SKIP**; no new business logic or domain model
- [-] NFR Requirements — **SKIP**; no new NFR, and the existing NFR-5.6 contract is explicit
- [-] NFR Design — **SKIP**; no new design pattern or logical component
- [-] Infrastructure Design — **SKIP**; local-only app, no infrastructure change
- [x] Code Generation — **COMPLETED**, merged to `main` on 2026-12-09 in PR #2, for U1a / C2 Shared Schemas and the fallback CI/C6 scope amendment
- [x] Build and Test — **COMPLETED**, focused validation for this task

### Operations

- **PLACEHOLDER**; no deployment or operations work is in scope.

## Code Generation Scope

- Keep the configured limit as the single source of truth: `CONFIG.cards.actualResultMaxChars`.
- Apply it to `card:addActualResult.result.text` in the shared IPC schema.
- Add example-based checks for the exact maximum and one character over it.
- Add a fast-check property for accepted values within the bound and rejected values above it.
- Configure a fixed fast-check seed in CI and run the existing unit/property suite on pushes and pull requests.
- Keep the existing hook's accepted 200 ms end-to-end limit by lowering its configured and mirrored timeout value after the new CI suite exposed a violation; do not weaken the timing test.
- Preserve request channels, empty-string behavior at the schema layer, and orchestrator validation.
- Do not modify the student's repository behavior, dependencies, application UI, or other IPC requests.

## Verification

- Run the focused shared-schema test file.
- Run the repository typecheck and lint commands if the runtime is available.
- Run the complete unit/property suite if dependencies and runtime are available; report any unavailable verification explicitly.
- Review `git diff --check` and confirm only planned files and AI-DLC task artifacts changed.

## Extension Compliance

- **Security Baseline:** N/A for this task; disabled in `aidlc-state.md`.
- **Resiliency Baseline:** N/A for this task; disabled in `aidlc-state.md`.
- **Property-Based Testing:** Partial mode. The IPC boundary invariant is applicable; use domain-shaped generated requests and retain example-based boundary cases. PBT-08 is met by CI execution with a fixed seed and fast-check's failure reporting. PBT-02 is N/A because no inverse/round-trip operation is introduced.
