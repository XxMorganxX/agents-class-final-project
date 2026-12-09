# Spike: CLI tutor (Pi's JSON calls on the student's Claude Code login)

Branch `spike/cli-tutor`, from `main` at 93437c4. Throwaway spike outside the AI-DLC gates, like
`tasks/spike-prototype.md`.

## Goal

Find out whether a headless Claude subscription (`claude -p`) can power Pi's model calls instead of
an API key, starting with the cheap half: the one-shot JSON calls (written-response grading,
prediction judging, the setup check, card regeneration). The card-writing agent stays on the pi SDK.

## Approach

- `ClaudeCliTutorModel` (`src/main/tutor/claude-cli-tutor-model.ts`) implements the existing
  `TutorModel` contract. `generateJson` spawns `claude -p`; `runAgent` delegates to the pi model.
- Wired in `app.ts` behind `PI_JSON_VIA_CLAUDE_CLI=1`, inside `BudgetedTutorModel` as before.
- All flags live in `config.claudeCliTutor`.

## Decisions

- **Isolation flags** (checked by hand with Claude Code 2.1.332, 2026-11-30): `--tools ""`,
  `--setting-sources ""` (no user/project/local settings, so no hooks and no CLAUDE.md from them),
  `--strict-mcp-config`, `--no-session-persistence`, plus `--settings {"disableAllHooks":true}`.
  A probe asked the model whether it saw any user CLAUDE.md content; it did not. It still sees the
  account email and environment block Claude Code always adds.
- **`--bare` rejected:** it never reads the OAuth/keychain login, so it can't use a subscription.
- **cwd is Pi's app-data folder**, never the student's repo.
- **Env:** `builderEnvironment` strips `ANTHROPIC_API_KEY`, so Claude Code uses its own login.
- **Budget:** CLI calls report `usd: 0`; the Haiku cap measures only Pi's API key. Claude Code's
  notional `total_cost_usd` goes to the event log as `reportedUsd` (event `claude-cli-json`).
- **`maxTokens` ignored:** `claude -p` has no flag for it.
- **No per-session cap on CLI calls** in the spike. Grading calls are one per student answer, so they
  are naturally bounded; subscription rate limits apply and come back as retriable `rate-limit`.

## Progress log

- 2026-11-30: probe run: about 3s wall per call from the shell, 734 input tokens, clean context.
- 2026-11-30: 11 unit tests written first, then the adapter; full suite 1198 passed; typecheck and
  lint clean.
- 2026-11-30: live check (`npm run test:live:cli`, no API key in the environment) passed 3 of 3 runs:
  setup check, checklist judgement and the written-response grader (got-it vs not-yet), through
  `createApp`. Single calls took about 1.6s; the grader's two calls together 3.3s.

## Open questions / not done

- The setup screen's "API key" check now goes through the CLI when the flag is on, so it no longer
  proves the key works; the key is still required at launch for the agent. A bad key shows up at the
  first card instead.
- Not checked: the hook loop with Pi's hook really installed in `~/.claude/settings.json`
  (`--setting-sources ""` should skip it; not observed).
- Moving the card-writing agent onto `claude -p` needs Pi's tools exposed over a local MCP server.
  That is the next spike if this one holds up.
- Terms: whether shipping Pi on users' subscriptions is allowed is a policy question, not answered here.
