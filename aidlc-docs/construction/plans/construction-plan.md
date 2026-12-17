# Construction Plan

**Stage:** CONSTRUCTION, all units
**Sources:** `inception/plans/execution-plan.md` (approved 2026-11-24), `inception/application-design/unit-of-work.md` (approved 2026-11-25), `docs/final-project-requirements.md`

## Starting point

Construction starts from the existing prototype (built 2026-11-29, see the "Spike Build" entries in `audit.md`). Each unit's design is reviewed and approved by the team, and the code is checked against it and changed where they differ.

## Order and stages

The stages are unchanged from the approved plan. The unit order was changed by the team on 2026-12-16 (see "Order change" below). Infrastructure Design is skipped for every unit (local-only app, execution plan).

| Order | Unit | Functional Design | NFR Requirements | NFR Design | Code Generation |
|---|---|---|---|---|---|
| 1 | U1a Project Skeleton and Contracts | Execute (U1a functional design plan, Question 1) | Execute | Execute | Execute |
| 2 | U1b Shared Core | Execute | Execute | Execute | Execute |
| 3 | U2 Builder Pairing and Setup | Execute | Execute | Execute | Execute |
| 4 | U4 Lesson Component Types | Execute | Execute | Execute | Execute |
| 5 | U3 Tutor Agent and Card Pipeline | Execute | Execute | Execute | Execute |
| 6 | U5 Session and Learning Record | Execute | Execute | Execute | Execute |
| 7 | U6 Desktop Shell and UI | Execute | Execute | Execute | Execute |
| 8 | U7 Video (optional) | Dropped (U1a functional design plan, Question 2) | | | |

Then, once for the whole product: Build and Test, followed by carrying changes back to the requirements, stories, vision document, technical environment document and README. Operations is not started.

## Order change (team, 2026-12-16)

**Before:** U1a, U1b, U4, U3, U5, U2, U6. **Now:** U1a, U1b, U2, U4, U3, U5, U6.

**The team's reason:** "the hook script's 75 ms limit may drop Claude Code events on a busy laptop, which would break the live demo."

**What U2 does first:** reproduce the failure under load, then choose a limit that still meets US-07's 200 ms total.

**Effect on dependencies.** The approved design has U2 depend on two later units: U3's `PiTutorModel` for the API key check, and U5's `handleBuilderEvent` for receiving events. Both already exist in the prototype, so U2 can be built and tested now. If U3 or U5 changes either one, U2's API key check and its hook-to-session check are run again in that unit's loop. The order in `unit-of-work.md` and `unit-of-work-dependency.md` is updated when changes are carried back to Inception.

## How each unit runs

1. **Questions.** The unit's three design question files are prepared together so the team can answer in one sitting. The three design stages and the code generation plan may be drafted together and reviewed in one sitting; the team's reply approves each one, and no code changes before that.
2. **Design.** Functional Design, then NFR Requirements, then NFR Design. Each one stops for approval.
3. **Code generation plan.** Lists every file the unit owns and marks it: *keep* (matches the approved design), *change* (differs, with the fix) or *create* (missing). Stops for approval.
4. **Code.** Only the listed changes are made, with tests. Typecheck, lint and the full test suite run. Stops for approval.
5. **Record.** `audit.md` and `aidlc-state.md` are updated at each gate, with real timestamps and the team's exact words.

## Standing rules

- When a document changes, check whether the requirements or user stories are affected and tell the team if they are.
- When a design decision is made during code generation, update the design document before going on.
- Anything not finished by the deadline is recorded as not finished.

## Progress

- [x] U1a (code approved 2026-12-16)
- [x] U1b (code approved 2026-12-16)
- [x] U2
- [x] U4
- [x] U3
- [x] U5
- [x] U6
- [x] U7 decision recorded (dropped, 2026-12-16)
- [x] Build and Test (whole product)
- [x] Changes carried back to Inception documents, vision, technical environment and README
