# Integration Test Instructions

The integration tests are part of `npm test`. They need no outside service. To run them alone:

| What works together | Command |
|---|---|
| Recorded Claude Code events through the whole app to cards, grades and the summary | `npm test -- src/main/app.test.ts` |
| The real hook script and the real server | `npm test -- src/main/hook-installer/pi-hook.test.ts` |
| The `/pi:start` plugin's scripts and a running app | `npm test -- test/support/plugin.test.ts` |
| Messages between the window and the app | `npm test -- src/main/ipc` |

**Expected:** all pass. They clean up their own files and processes.

## Live checks (opt-in)

| Command | Needs | Cost |
|---|---|---|
| `npm run test:live:cli` | Claude Code logged in | Four short calls on your Claude plan |
| `npm run test:live -- test/live/tutor.live.test.ts` | Anthropic key in `.env` | A few cents |
| `npm run test:live -- test/live/builder.live.test.ts` | Claude Code logged in, key in `.env` | Three calls on your Claude plan |
| `npm run test:live -- test/live/ac4-review.live.test.ts` | Both | At most $0.50 and 30 Claude calls. A person then marks the 20 questions in `out/ac4/` |
| `npm run test:live:openai` | Nothing for the made-up-key check; an OpenAI key for the rest | Free without a key |

## By hand, on a Mac

1. Follow the README in a fresh clone until the setup screen passes.
2. Copy `~/.claude/settings.json`. Install the hooks, use Claude Code for a turn, then press **Remove Vibe Killer hooks**. The file must be exactly as it was.
3. Install the plugin, type `/pi:start` in a Claude Code session, and check that the window opens and follows that session.
4. Build part of the chat app with Claude Code, answer the cards, and press **End session**.
