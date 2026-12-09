# Spike: `/pi:start`, a Claude Code plugin that ties Pi to one session

Branch `spike/slash-pi`, from `spike/cli-tutor` (d706429). Throwaway spike outside the AI-DLC gates.
It changes approved Inception decisions on pairing (C6 hook installer, FR-1.4 user-level settings,
AC-6), so the real build needs the team's agreement first.

## Goal

The student types one command in their Claude Code session. Pi's window opens beside it, follows
only that session, and asks questions while Claude works, aimed at the student's understanding of
the system being built.

## Approach

- `plugin/`: a Claude Code plugin (`.claude-plugin/plugin.json`), listed in the repo's marketplace
  (`.claude-plugin/marketplace.json`).
  - `commands/start.md` (`/pi:start`) runs `bin/pi-launch.mjs <session id> <project dir>` through
    the `!` pre-run, with `${CLAUDE_SESSION_ID}` and `${CLAUDE_PROJECT_DIR}`.
  - `hooks/hooks.json` registers `hooks/pi-hook.mjs` for UserPromptSubmit, PostToolUse
    (Edit|Write|MultiEdit), Stop and SessionEnd. No edit to `~/.claude/settings.json`.
- The launcher: if the pairing file (`~/.pi-sidecar/runtime.json`) names a live Pi, it POSTs
  `/bind` with the launch token; otherwise it starts Pi (`npm start`, detached, Claude Code's own
  variables left out) with `PI_BIND_SESSION` and `PI_BIND_REPO`.
- Pi: the hook server has a token-protected `POST /bind`; binding goes through setup's own
  `chooseRepo`; the hook intake drops other sessions' events (`other-session`) and turns the bound
  session's SessionEnd into `endSession()` (summary card). Setup's hooks step passes while bound.
  Pi writes the runtime file a second time at the pairing path and removes it at quit.
- Teaching focus: `agentSystem` now asks Pi to check system understanding first (parts,
  responsibilities, data and control flow, what breaks when a part fails), preferring
  system-design-graph and prediction cards.

## Decisions

- **Plugin over a user-level hook install:** hooks come and go with the plugin; no settings edit,
  no backup and restore, and Pi only listens to the session that asked.
- **Session ID from `${CLAUDE_SESSION_ID}`**, not from spotting the command in UserPromptSubmit:
  direct, and the launcher validates it (`^[A-Za-z0-9_-]{1,128}$`) before use.
- **Command name `/pi:start`:** Claude Code namespaces plugin commands (`<plugin>:<command>`);
  a bare `/pi` was not found in a real `claude -p` run, and `/pi:pi` reads badly.
- **Unbound Pi keeps the old behaviour** (`npm start` by hand still uses the installer and every
  session in the chosen repo).

## Progress log

- 2026-11-30: unit tests: intake binding (5), `/bind` route (5), app wiring (6), plugin files and
  real scripts against a real HookServer (9). Full suite 1223 passed; typecheck and lint clean.
- 2026-11-30: real Claude Code 2.1.332, `claude -p "/pi:start" --plugin-dir plugin` in a throwaway
  git repo, with a recorder standing in for Pi at the pairing file. Observed, three runs:
  UserPromptSubmit, then `/bind` with the right token and the run's session ID and project folder,
  then Stop and SessionEnd, all with the same session ID. Claude repeated Pi's line and did nothing else.
  `/pi` alone was not found ("closest match is /pi:pi").

## Not done or not observed

- Cold start: the launcher starting Pi with `npm start` was not run for real. Pi still needs
  `ANTHROPIC_API_KEY` in `.env` for card writing, so without a key it would show its startup error.
- The real Electron Pi receiving `/bind` from real Claude Code (covered by the app test with a real
  HookServer and by the recorder run, not by one run end to end).
- A second `/pi:start` while bound switches sessions but keeps the same Pi session (cards and
  learning record carry over).
- The `/pi:start` prompt itself reaches the tutor as a prompt event when Pi is already bound to that
  session.
- Interactive Claude Code may offer the bare `/pi` when unambiguous; only `-p` was tried.
