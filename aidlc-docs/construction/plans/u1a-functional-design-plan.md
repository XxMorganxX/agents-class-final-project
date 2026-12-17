# Functional Design Plan: U1a Project Skeleton and Contracts

**Story:** US-33 (one config module for every prompt and limit)
**Components:** C1 Config, C2 Shared Schemas, C22 Composition Root skeleton, the `TutorModel` and `BuilderBridge` contracts, the ports and the fakes

## Steps

- [x] Read the unit definition, story map, US-33 and the component designs
- [x] Compare them with the existing code in U1a's folders
- [x] Team answers the questions below
- [x] Check the answers for gaps or contradictions
- [x] Write `u1a/functional-design/domain-entities.md` (config sections, shared types, contracts)
- [x] Write `u1a/functional-design/business-rules.md` (config validation, boundary checks, the "one config module" rule)
- [x] Write `u1a/functional-design/business-logic-model.md` (startup order, validation flow, testable properties)
- [x] Team approves the functional design (2026-12-16)

There is no `frontend-components.md`: U1a has no user interface.

## Questions

Please answer with a letter and a short reason after each `[Answer]:` tag.

## Question 1
`unit-of-work.md` expected U1a to skip Functional Design because it has almost no business logic, and left the decision to the start of U1a. The config module has since gained about a dozen rules between settings (for example, the Builder's time limit can't be longer than the time a checked card is allowed to take). Should U1a have a Functional Design?

A) Yes, a short one covering the config rules, the shared types and the startup order (recommended: these rules decide whether Pi starts)

B) No, skip it as originally expected and go straight to NFR Requirements

X) Other (please describe after [Answer]: tag below)

[Answer]: A. The option marked recommended, accepted by the team ("yes use recommended then continue").

## Question 2
U7 (videos) was to be built only if every core unit was approved by 2026-12-10. That date has passed and no unit is approved. The README still lists generated videos in the MVP. What should happen to U7?

A) Drop U7, apply the approved rule for a dropped U7 (video-only criteria become not applicable), and remove videos from the README's MVP list (recommended)

B) Change the rule and try to build U7 before the deadline

X) Other (please describe after [Answer]: tag below)

[Answer]: A. The option marked recommended, accepted by the team ("yes use recommended then continue").

## Question 3
The approved requirements name Claude Haiku 5.5 as Pi's only model (FR-0.1). The code can also run Pi on OpenAI's `gpt-6-luna`, chosen in `.env`. Should the product keep both?

A) Haiku 5.5 is the main model and OpenAI stays as a supported alternative; FR-0.1, NFR-7.1 and the technical environment document are updated to say so

B) Haiku only: remove the OpenAI support from the code and the README

C) OpenAI is the main model for the final product, with Haiku as the alternative; the same documents are updated

X) Other (please describe after [Answer]: tag below)

[Answer]: A. No option was marked recommended here. The agent applied A under the team's instruction "yes use recommended then continue"; the team confirms or changes it at the design review.

*Note (2026-12-16): confirmed with no changes when U1a was approved. See `audit.md`, 2026-12-16T20:57:57Z, which covers the six answers the agent filled in.*

## Question 4
When a setting is invalid, US-33 says Pi refuses to start and names the value. If several are wrong, what should the message show?

A) Every problem found, but the rules between settings are checked only once each setting is valid by itself (what the code does now)

B) Only the first problem

C) Every problem of both kinds in a single pass, even if some settings are malformed

X) Other (please describe after [Answer]: tag below)

[Answer]: A. Not marked recommended in this file; A was shown to the team as the current behavior. Applied under "yes use recommended then continue"; the team confirms or changes it at the design review.

*Note (2026-12-16): confirmed with no changes when U1a was approved. See `audit.md`, 2026-12-16T20:57:57Z, which covers the six answers the agent filled in.*

## Question 5
A test fails if a prompt or limit appears outside the config module. The code allows exceptions when a line carries a `config-ok:` comment with a reason (about 19 lines today, for things like drawing sizes). Is that acceptable under US-33?

A) Yes, keep exceptions with a written reason, for values that aren't something we would tune

B) No, allow no exceptions and move every value into config

X) Other (please describe after [Answer]: tag below)

[Answer]: A. Not marked recommended in this file; A was shown to the team as the current behavior. Applied under "yes use recommended then continue"; the team confirms or changes it at the design review.

*Note (2026-12-16): confirmed with no changes when U1a was approved. See `audit.md`, 2026-12-16T20:57:57Z, which covers the six answers the agent filled in.*

## Question 6
`package.json` still calls the app "throwaway spike prototype", version `0.0.0-spike`. What should the submitted product be called?

A) Version `1.0.0`, described as "Pi, a learning sidecar that runs beside Claude Code"

B) Version `0.1.0` with the same description, to signal a first MVP

X) Other (please describe after [Answer]: tag below)

[Answer]: A. No option was marked recommended here. The agent applied A under the team's instruction "yes use recommended then continue"; the team confirms or changes it at the design review.

*Note (2026-12-16): confirmed with no changes when U1a was approved. See `audit.md`, 2026-12-16T20:57:57Z, which covers the six answers the agent filled in.*
