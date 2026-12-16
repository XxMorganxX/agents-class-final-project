# Code Summary: U1a Project Skeleton and Contracts

U1a's existing code was checked against the approved design. Most of it matched and was kept (list in `plans/u1a-code-generation-plan.md`).

## Changed

| Rule | Change | Files |
|---|---|---|
| CHK-3 | `firstFailingField` names the field behind a rejected message. It never returns the value, and hides unknown field names because the sender chose them | `src/shared/schemas/check.ts`, `check.test.ts` |
| CFG-2 | Two tests prove that every invalid setting is named. The code already did this | `src/shared/config.test.ts` |
| MOD-1, MOD-2 | Notices about spending and failures say "model", not "Haiku" | `src/shared/config.ts`, `config.test.ts` |
| Identity | Version 1.0.0 and a product description | `package.json`, `package-lock.json` |
| U1a-N7 | Node pinned to 24.15.0 | `.nvmrc` |

## Documents updated

Requirements (FR-0.1, FR-7), stories (E9), `docs/technical-environment.md` and the README now record the OpenAI alternative and the dropped video unit.

## Checks (2026-12-16, Node 24.4.1)

- Typecheck and lint pass.
- The suite has 1,250 tests, 7 of them new. It passed in full on 3 of 5 runs. One run had 3 failures and another had 1.
- All the failures are tests that send an event through the real hook script. The same test files passed 3 of 3 times when run alone, and the previous code passed 4 of 4 full runs. The likely cause is the script's 75 ms limit on a busy machine. **Not fixed in U1a.**

## Left for later units

- **U1b, U6:** use `firstFailingField` in the hook intake and the IPC handler.
- **U2:** decide the hook script's time limit. At 75 ms it can drop an event on a busy laptop; US-07 allows up to 200 ms in total.
- **U4, U6:** the session summary card and the footer still say "Haiku" (MOD-2).
