# Spike: OpenAI as a second model provider (spike/openai)

Outside the AI-DLC gates, like the other spikes. Inception chose Claude Haiku 5.5 on the Anthropic
API (FR-0.1, NFR-7.1); this spike only shows the cost of adding a second provider.

## Goal

Pi can run its own model calls (card writing, grading, the setup key check) on the OpenAI API
instead of Anthropic, picked in `.env`, with nothing else in Pi changing.

## Approach

- The pi SDK (`@earendil-works/pi-ai` 1.4.0) already speaks OpenAI's Responses API. So the change
  stays inside the TutorModel boundary: PiTutorModel is given a provider and a model ID instead of
  always using `anthropic`.
- Config holds both providers (model ID, key variable). `.env` chooses one.
- Model: `gpt-6-luna`. In pi's catalog it costs the same as Haiku 5.5 ($0.10 in, $0.50 out per
  million tokens), so the session cap means the same thing on either provider.

## Decisions

- **Choosing the provider:** `PI_MODEL_PROVIDER=anthropic|openai` in `.env`. Left empty, Pi uses
  `ANTHROPIC_API_KEY` if set, else `OPENAI_API_KEY`. An explicit choice requires its own key, so a
  typo can't silently bill the other account. An unknown value is a startup error naming it.
- **Reasoning:** gpt-6-luna is a reasoning model. pi sends `reasoning.effort: "none"` when no
  reasoning level is passed (checked in `api/openai-responses.js`), and the agent session already
  runs with `thinkingLevel: "off"`. So the 20-token key check and 400-token grading budgets aren't
  eaten by hidden reasoning. No code change needed for that.
- **Cost cap:** pi reports dollar cost from its catalog for both providers, so the budget ledger is
  unchanged. Its config name (`caps.haikuUsd`) and the "Haiku budget" wording stay for now.
- **Left alone:** the `claude -p` paths (Builder bridge, CLI tutor). They are Claude Code, not Pi's
  provider. With `PI_JSON_VIA_CLAUDE_CLI=1` and OpenAI, grading runs on Claude Code and card writing
  on OpenAI; that combination works but is odd.

## Progress log

- 2026-11-30: branch `spike/openai` from main `b57c07f`. Read pi-ai's catalog and OpenAI adapter.
- Config: `model` now holds `providers.anthropic` and `providers.openai` (ID, key variable) and
  `providerEnvVar`. Setup text no longer names Anthropic. `builder.strippedEnvVariables` also
  strips `OPENAI_API_KEY` from Claude Code's environment.
- `readEnv` returns `{provider, apiKey}`; tests first (red, then green). Startup error
  `unknown-provider` added. PiTutorModel takes `provider`; app.ts passes it from `.env`.
- Found: Node's `parseEnv` reads `KEY=   ` followed by a newline as the next line's text. That was
  already true before this change, but now that `.env.example` has more lines it matters more:
  trailing spaces after an empty key would make the next line its value. Left as is; noted.
- Live (`npm run test:live:openai`): a made-up key reached api.openai.com, got 401, classified as a
  non-retriable server error, which setup shows as "key rejected". Real calls skipped: no
  `OPENAI_API_KEY` here.
- Full suite 1230 passed; typecheck and lint clean.

## Open questions

- Does the team want a second provider at all? It changes FR-0.1 / NFR-7.1 if kept.
- Rename `haikuUsd` and the "Haiku budget" text to something provider-neutral if this is kept.

## Out of scope

- Other providers pi supports (Google, Bedrock, OpenRouter). The same pattern would cover them.
- OpenAI for the Builder (that's Claude Code).
