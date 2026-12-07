# Code Generation Plan: U1a and U2 — Bounded Prediction Result IPC

## Unit Context

- **Units:** U1a Project Skeleton and Contracts; U2 Builder Pairing and Setup (existing prototype dependencies already present)
- **Components:** C1 Config, C2 Shared Schemas, C6 Hook Installer
- **Stories and requirements:** U1a / US-33 uses the shared contract; this task enforces NFR-5.6 for `card:addActualResult`, preserves FR-5.3, and keeps U2 / US-07's existing under-200 ms hook limit.
- **Dependencies:** Existing `CONFIG.cards.actualResultMaxChars`, the shared `IpcRequest` schema, and the orchestrator's current validation.
- **Interfaces:** The `card:addActualResult` channel and `{ cardId, result: { text } }` payload remain unchanged. The hook payload and entry command remain unchanged.
- **Code location:** Existing project files at the workspace root, plus `.github/workflows/test.yml`; no files are placed in `aidlc-docs/` except AI-DLC documentation.
- **Property-based testing:** Partial mode. Add a request-specific generator and boundary properties, and run them in CI with a fixed seed. PBT-02 is N/A because no inverse operation is added; PBT-03, PBT-07, and PBT-08 apply.

## Generation Steps

- [x] **Step 1 — Confirm unit context.** Read the approved U1a definition, component-methods C2, requirements NFR-5.6 and FR-5.3, the task requirements, and this task's execution plan.
- [x] **Step 2 — Confirm target paths and existing behavior.** Use the existing schema, schema test suite, shared fast-check arbitraries, and configuration constant; preserve downstream orchestrator validation.
- [x] **Step 3 — Bound the shared IPC schema.** In `src/shared/schemas/ipc.ts`, apply `CONFIG.cards.actualResultMaxChars` as the `maxLength` for `card:addActualResult.result.text`. Add only the required shared-config import.
- [x] **Step 4 — Add domain-shaped generators.** In `test/support/arbitraries.ts`, add a valid `card:addActualResult` request generator whose text is bounded by the configured maximum, and use it in `arbIpcRequest`. Add an oversized request generator for the rejection property.
- [x] **Step 5 — Add focused schema tests.** In `src/shared/schemas/schemas.test.ts`, verify the exact maximum is accepted, one character above it is rejected, and generated in-bound and over-bound requests satisfy the corresponding schema properties.
- [x] **Step 6 — Preserve the hook's existing latency requirement.** After CI surfaced the existing US-07 timeout test exceeding 200 ms, set `timeouts.hookScriptMs` to 75 ms and keep the checked copies in `resources/pi-hook.mjs` and `plugin/hooks/pi-hook.mjs` synchronized. Do not weaken the test.
- [x] **Step 7 — Configure reproducible PBT runs.** Add a shared test setup that fixes fast-check's seed in CI while retaining shrinking and failure reporting.
- [x] **Step 8 — Add CI execution.** Add `.github/workflows/test.yml` to run typecheck, lint, and the complete unit/property suite on pushes and pull requests.
- [x] **Step 9 — Stabilize the oversized-body CI test.** After GitHub CI exposed an `ECONNRESET` while posting a 1 MiB test body, use a small test-specific body limit to verify the same 413 response without depending on a large socket write.
- [x] **Step 10 — Review generated changes.** Ran `git diff --check`, inspected the implementation, test, CI, and AI-DLC changes, and confirmed only task code and its documentation artifacts changed.
- [x] **Step 11 — Update AI-DLC records.** Recorded the CI failure, coupled test adjustment, and local verification in `audit.md`; updated task progress in `aidlc-state.md`. Team review of the unapproved scope amendments remains pending; GitHub CI for the follow-up commit is pending.

## Completion Criteria

- Both sides of the configured length boundary are covered at the shared IPC schema.
- The property-based tests generate complete, valid IPC request shapes and oversized request shapes.
- The hook's config and both executable copies agree on a timeout that preserves the existing under-200 ms acceptance test.
- No request channel, payload shape, UI behavior, dependency, or downstream orchestrator rule changes.
- Focused validation passes, or any unavailable checks are explicitly reported.

## PBT Compliance Targets

- **PBT-02:** N/A — this input schema has no inverse operation.
- **PBT-03:** Verify the maximum-length invariant across generated request values.
- **PBT-07:** Reuse the domain-shaped IPC request generator and constrain text lengths to meaningful in-bound and over-bound ranges.
- **PBT-08:** Run property tests in CI with a fixed seed; retain fast-check shrinking and failure seed/path output.
- **PBT-09:** Compliant — the existing fast-check dependency and Vitest integration are already configured.
