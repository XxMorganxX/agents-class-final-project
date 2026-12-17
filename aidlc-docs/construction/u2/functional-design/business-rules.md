# Business Rules: U2 Builder Pairing and Setup

"Q" refers to `plans/u2-design-questions.md`. Rules marked **new** differ from the existing code.

## The hook script (US-07)

- **HKS-1** The script always exits with status 0 and prints nothing, whatever happens.
- **HKS-2** If Pi isn't running, it exits at once.
- **HKS-3 (new)** It sends the event over a plain local socket and exits as soon as the operating system has accepted it. It doesn't wait for Pi's answer. (Q1)
- **HKS-4** It gives up after 75 ms. An event that can't be sent by then is lost, because Claude Code's speed comes first. (Q1)
- **HKS-5 (new)** It sends only the fields listed in `domain-entities.md`. If the input isn't a JSON object, it sends nothing. (Q2)
- **HKS-6 (new)** The installed script and the plugin's script are the same except for how they find Pi. A test compares them.

## Receiving events (US-06, NFR-5.3)

- **SRV-1** The server listens on `127.0.0.1` only.
- **SRV-2** Every request needs this launch's token, checked before the body is read. A wrong or missing token gets 401 and is logged without the token.
- **SRV-3** A valid event is answered first and handled afterwards. It is handled even if the script has already left.
- **SRV-4 (new)** An event is checked against the schema for its own kind. A rejection is logged with the event name only if Pi knows it, and with the field that failed, never a value (EVT-7, EVT-8, CHK-3).
- **SRV-5 (new)** A second copy of an event received in the last 2 seconds is ignored and logged as `duplicate`. Copies are recognized by the ids Claude Code gives each event, never by similar content (Q3):

  | Event | A copy has the same |
  |---|---|
  | `PostToolUse` | Session and `tool_use_id`. Every edit has its own id |
  | `UserPromptSubmit` | Session and `prompt_id`. Every prompt has its own id |
  | `Stop` | Session, `prompt_id`, `stop_hook_active` and closing message. A turn has no id of its own |
  | `SessionEnd` | Not checked. Only the plugin sends it, and ending twice changes nothing |

- **SRV-5a (new)** No real change is dropped. Two edits to the same file count as two events however close together they are, even if everything but their id is equal. If a field in the table is missing or isn't text (true or false for `stop_hook_active`), Pi handles the event. The worst case is then handling a copy twice. (Q3)
- **SRV-6** If the port is taken, Pi doesn't start and says another copy may be running.

## Following one session (US-06, EVT-1)

- **BND-1** `/pi:start` names a session and a folder. The folder goes through the same checks as a folder chosen in setup.
- **BND-2** While Pi follows a session, the hooks step of setup passes, because the plugin has its own hooks.
- **BND-3 (changed 2026-12-17, proposed, awaiting team review)** A second `/pi:start` moves Pi to the new session. If Pi's teaching session is still going, the cards and the learning record stay. Cards about the earlier project aren't marked as changed by activity in the new one. Runs still waiting for the earlier project are dropped, and so is a card whose run started there but hadn't proposed it yet.
- **BND-4 (new, proposed, awaiting team review)** `/pi:start` after Pi's session has ended starts a fresh one: an empty feed, a new learning record and a new turn. A summary that wasn't read yet is gone.
- **BND-5 (new, proposed, awaiting team review)** The $0.25 and 15-check limits count for the whole launch, so they carry over into a fresh session. Closing and opening Pi is the only way to reset them. The fresh session's summary shows the launch's total cost.
- **BND-6 (new, proposed, awaiting team review)** `/clear` in Claude Code doesn't end Pi's session. Claude Code gets a new session id, so the student runs `/pi:start` again and goes on with the same cards. Both hook scripts send the reason Claude Code gives for ending a session.
- **BND-7 (new)** While the demo is open, `/pi:start` brings its window to the front and says the demo must be closed first. The demo never follows a real session.
- **BND-8 (new)** An event of the earlier session that was still being read when Pi moved is ignored.
- **BND-9 (new, 2026-12-17)** A test run settles only predictions asked in the same Claude Code session and project. When Pi moves to another session, it forgets the last test run. Cards shown before any `/pi:start` count as the same session if the folder is the same.

## Installing and removing hooks (US-04, US-05)

- **INS-1** Nothing is written until the student confirms the exact entries shown.
- **INS-2** Only Pi's entries are added, after the student's own. Every other key and hook is unchanged. Installing twice adds nothing. An entry is Pi's only if it runs Pi's own script with `node`, or is exactly the command Pi writes with another folder in it (an older or moved copy). A student's hook with a similar file name stays. (Changed 2026-12-17)
- **INS-3** A settings file that isn't valid JSON is never written to.
- **INS-4** Removing restores the backup's exact bytes if the file hasn't changed since Pi wrote it. Otherwise only Pi's entries go, and the student's edits stay.
- **INS-5** The settings file is replaced in one step, so a crash never leaves half a file.
- **INS-6 (new)** At launch, if any Pi entry is installed and Pi's copy of the script is missing or differs from this version's, Pi replaces that copy. It touches only its own data folder. If that fails, it logs it and starts anyway. Demo mode skips this. (Q4)
- **INS-7 (new)** The hooks count as installed only if they run the script in this Pi's data folder. Otherwise setup says they are incomplete, and installing again replaces them.

## Setup checks (US-01 to US-03)

- **SET-1** Four steps run in order: project folder, hooks, Claude Code login, API key. Each failure names what is missing and how to fix it.
- **SET-2** A missing key stops the launch with a message that names the variable and the file. The key never reaches the window, a log or another program.
- **SET-3** The chosen folder is stored as its real path and kept for the next launch. If it is gone, the step fails and asks for a new one.
- **SET-4** A folder that holds Pi's data or the Claude Code settings file is refused, because Pi never writes inside the folder it watches.
- **SET-5** The key check is one very small model call and counts toward the spending limit.
- **SET-6 (new, 2026-12-17)** An `.env` file saved with a byte-order mark works, and a key that is only spaces counts as missing.
- **SET-7 (new, 2026-12-17)** If `PI_MODEL_PROVIDER` isn't a known provider, the error names the variable and the choices but never the value, because someone may have pasted a key there. (SET-2)
- **SET-8 (new, 2026-12-17)** If the app's data folder can't be created or written to, the app says so and stops. Before, it closed with no message.
