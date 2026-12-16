# Code Generation Plan: U1a Project Skeleton and Contracts

**Story:** US-33. **Depends on:** nothing. **Used by:** every later unit. **Code location:** repository root.
This plan is the single source of truth for U1a's code generation. Existing files are checked against the approved design; only the steps below change code.

## Files that match the design (keep)

| Files | Checked against |
|---|---|
| `src/shared/schemas/` (except `check.ts`), `result.ts`, `template.ts` | Domain entities, CHK-1, CHK-2, CHK-4 |
| `src/main/ports.ts`, `tutor-model.ts`, `builder-bridge.ts`, `agent-summary.ts` | Contracts |
| `src/main/app.ts` | Launch and Quit |
| `eslint.config.mjs`, `test/support/config-leaks.ts`, `test/fakes/` | SRC-1, SRC-2, U1a-N2 to N4 |
| `.github/workflows/test.yml`, TypeScript, Vite, Forge and Vitest config | U1a-N8 |

## Steps

- [x] **Step 1. Failing-field helper (CHK-3).** Test first: in `src/shared/schemas/check.test.ts`, the helper returns the first failing path and never a value. Then add it to `src/shared/schemas/check.ts`. U1b and U6 start using it in their own loops.
- [x] **Step 2. All problems reported (CFG-2).** Add tests to `src/shared/config.test.ts`: two invalid settings are both named, and two broken rules between settings are both named. Change `config.ts` only if one fails.
- [x] **Step 3. Model wording (MOD-1, MOD-2).** In `src/shared/config.ts`, change "Haiku" to provider-neutral words in `windowText` and `setupText`, and describe the two providers as supported in the comments. Update the tests that quote the old text.
- [x] **Step 4. Product identity.** `package.json` and `package-lock.json`: version `1.0.0`, description "Pi, a learning sidecar that runs beside Claude Code".
- [x] **Step 5. Node version (U1a-N7).** `.nvmrc`: `24.15.0`.
- [x] **Step 6. Carry decisions back.** Update FR-0.1 and NFR-7.1 (OpenAI alternative), record U7's drop and its not-applicable criteria, and update `docs/technical-environment.md` and the README's MVP list.
- [x] **Step 7. Verify.** Run typecheck, lint and the full suite, and record the real results. (Typecheck and lint pass. The suite passed 3 of 5 runs; see the code summary for the intermittent hook-script failures.)
- [x] **Step 8. Summarize.** Write `aidlc-docs/construction/u1a/code/code-summary.md`.

## Story coverage

- [x] US-33: criteria 1 and 2 are covered by existing tests; criterion 3 by existing tests and Step 2.

## Property-based testing

PBT-02, PBT-03 and PBT-07 are met by the schema and config property tests. PBT-08 is met by shrinking and the fixed CI seed. PBT-09 is decided in `tech-stack-decisions.md`.
