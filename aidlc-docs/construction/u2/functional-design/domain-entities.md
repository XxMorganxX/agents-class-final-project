# Domain Entities: U2 Builder Pairing and Setup

**Stories:** US-01, US-03 to US-07. **Components:** C5 Hook Server, C6 Hook Installer, C7 Setup Checks. "Q" refers to `plans/u2-design-questions.md`.

## Two ways to connect (Q5)

The `/pi:start` plugin is the main way. The installed hooks are the supported alternative.

| | Installed hooks (alternative) | `/pi:start` plugin (main) |
|---|---|---|
| Set up by | The setup screen, with the student's consent | `claude plugin install`, once |
| Changes `~/.claude/settings.json` | Yes: three entries, with a backup | Pi doesn't edit it; Claude Code keeps its own plugin settings |
| Events | `UserPromptSubmit`, `PostToolUse`, `Stop` | The same three, and `SessionEnd` |
| Follows | Every session in the chosen project | Only the session that ran `/pi:start` |
| Script | `resources/pi-hook.mjs`, copied into Pi's data folder | `plugin/hooks/pi-hook.mjs` |
| Finds Pi through | The runtime file beside the script | The pairing file in `~/.pi-sidecar/` |

## Entities

| Entity | Holds | Lives |
|---|---|---|
| Runtime file | Port, token, process id. Owner-only (`0600`) | Pi's data folder, plus a copy as the pairing file. Written at launch, deleted at quit |
| Hook entry | Event, matcher (file changes only) and command. Never the token or port | `~/.claude/settings.json` |
| Settings backup | The exact bytes of the settings file before install | Pi's data folder, until the hooks are removed |
| Install record | Hash of the file Pi wrote, whether a file existed before, whether the backup is free of Pi entries | Pi's data folder, until the hooks are removed |
| Stored setup | The chosen project folder, as its real path | Pi's data folder, across launches |
| Session binding | Session id and project folder named by `/pi:start` | Memory, until Pi closes or a new `/pi:start` |
| API key and provider | Read from `.env` at launch | Main process memory only |
| Step result | Step, pass or fail, what is missing, how to fix it. Never the key | Sent to the window |

## The event the script sends (new, Q2)

The script keeps only these fields, when they are present:

| Field | Why Pi needs it |
|---|---|
| `hook_event_name`, `session_id`, `cwd` | Which event, session and folder |
| `tool_name`, `tool_input.file_path` | Which file changed, and how |
| `prompt` | What the student asked for |
| `reason` | Why a Claude Code session ended. `clear` doesn't end Pi's session (BND-6) |
| `last_assistant_message`, `transcript_path` | The end of a turn, and the test runs in it |
| `tool_use_id`, `prompt_id`, `stop_hook_active` | Telling a second copy from a new event (Q3) |

The ids are in the payloads recorded from Claude Code 2.1.332: the five tool events have five different `tool_use_id`s, while all seven events of that turn share one `prompt_id`. So `prompt_id` alone can't tell two edits apart. Pi's schema check keeps both ids today but doesn't name them. U2 names them as optional fields that accept any value, so a missing or odd id never causes an event to be rejected.
