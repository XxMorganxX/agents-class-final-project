# Hook fixtures

Claude Code hook payloads for C8 Builder Events and everything downstream of it (U1b, U3, U5, U2, U6).

## `recorded/` (real)

Recorded once on 2026-11-29 from **Claude Code 2.1.332** (model `claude-haiku-5-5`). A throwaway git repo in the session scratchpad got a temporary **project-level** `.claude/settings.json` whose `PostToolUse` (matcher `Edit|Write|MultiEdit|Bash`), `Stop` and `UserPromptSubmit` hooks appended stdin to a file. `claude -p` ran there once with `--setting-sources project`, so no user-level hook or setting was involved and `~/.claude/settings.json` was never touched. The repo was deleted afterwards.

The session wrote `add.js` and `add.test.js`, edited `add.js`, ran `node --test add.test.js` (passes), wrote `fail.test.js` and ran `node --test fail.test.js` (fails, exit code 1).

Scrubbing (a one-off script, not committed): the repo path became `/home/student/chat-app`, the transcript path became `/home/student/.claude/projects/-home-student-chat-app/<session>.jsonl`, and the transcript keeps only `user` and `assistant` lines (with their `message`, `toolUseResult`, ids and timestamps), two `attachment` stubs and the `api-request-blob` lines that repeat Bash calls. Account ids, request shapes and thinking text are removed. Everything else is as recorded.

What the recording showed:

- **`Stop` carries `last_assistant_message`**, Claude's end-of-turn text. C8 uses it and falls back to the transcript.
- **A failing Bash command fires no `PostToolUse`** (Claude Code sends `PostToolUseFailure` instead). Test runs therefore come from the transcript, not from hook payloads.
- In the transcript, a failed command's `tool_result` has `is_error: true` and text starting `Exit code N`. A command Claude Code refused to run also has `is_error: true` but no exit code; it isn't a test run.
- The transcript has many line types (`attachment`, `api-request-blob`, `queue-operation`, `system`, ...). Only `user` and `assistant` lines are conversation; `api-request-blob` repeats tool calls and must not be counted twice.
- Extra payload fields Pi ignores: `prompt_id`, `effort`, `tool_use_id`, `duration_ms`, `background_tasks`, `session_crons`.

## Synthetic

`synthetic.*` in `index.ts` builds hand-made variants from the recorded shapes: a prompt from another repo, a Write from a look-alike sibling folder, a Write to a file outside the repo, a Read, and a MultiEdit. Multi-turn transcripts used by the C8 tests are built in the tests themselves and are synthetic too.
