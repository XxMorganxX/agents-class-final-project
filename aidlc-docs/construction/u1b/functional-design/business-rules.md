# Business Rules: U1b Shared Core

"Q" refers to `plans/u1b-design-questions.md`. Rules marked **new** differ from the existing code.

## Card types (US-13)

- **REG-1** The agent can only propose a registered card type. The tool it is given lists exactly the registered types, each with its own fields.
- **REG-6 (changed in Build and Test)** The tool's inputs are one object with three named parts: type, concept and fields. The agent toolkit passes only named parts on to Claude, so a list of alternatives at the top reaches the model as a tool with no inputs. The tool alone doesn't catch one type sent with another type's fields; REG-2 does, before anything is shown.
- **REG-2** Fields and responses are checked against their type's schema before use. A type that isn't registered never passes.
- **REG-3** Registering the same type twice, or an exercise with no response schema, is a bug in Pi and stops the launch.
- **REG-4** A new type needs no change to the registry, the agent loop, the feed or grading.
- **REG-7 (new, 2026-12-17)** When a proposed card is malformed, the model is told only what is wrong for the card type it picked. Before, it also got the problems of every other type. It can fix the call in the same run.
- **REG-5** If the window doesn't know a card's type, it shows the content as plain text with a **Next card** button, so the student is never stuck.

## Claude Code activity (US-06, FR-1.3)

- **EVT-1** Opened as an app, Pi follows every Claude Code session working in the chosen project. Started with `/pi:start`, it follows only that session, and that session ending ends Pi's session. (Q1) `/clear` is the exception (U2 BND-6).
- **EVT-2** Activity outside the chosen project is ignored. Both the folder Claude Code runs in and the changed file must be inside, after following symbolic links.
- **EVT-3** Only Edit, MultiEdit and Write count as file changes.
- **EVT-4** Events are handled in the order they arrive, even while a finished turn's transcript is still being read.
- **EVT-5** A test command counts as a test run only if it has a result. A failed command with no exit code never ran, so it doesn't count.
- **EVT-6** When events are merged, each file appears once, and prompts and test runs keep their order. A second copy of one event is dropped before this, in the intake (U2 SRV-5).
- **EVT-7 (new)** A rejected event is logged with the field that failed *for that kind of event*. Today the check compares the event with all four kinds at once, so a prompt event with no prompt is reported as missing `tool_name`.
- **EVT-9 (new, 2026-12-17)** A command counts as a test run only if it starts a test program. Commands that only mention one, such as `git commit -m "npm test"`, `cat test.log` or `npm install jest`, don't count.
- **EVT-8 (new)** An event name Pi doesn't know is logged as "unknown". Today the sender's own text is copied into the metadata log, which breaks CHK-3 (U1a).

## Cost limits (US-27)

- **BUD-1** Every paid call reserves its estimate first. If used + reserved + the new estimate would pass the cap, the call doesn't start.
- **BUD-2** After the call, its true cost replaces the estimate, even if it is higher. (Q2)
- **BUD-3** Once spending meets or passes a cap, no further call starts. Spending can pass a cap only by what calls already running cost above their estimates. (Q2)
- **BUD-4** The first refusal also closes the cap. A smaller call that would still fit is refused too, so the student sees one clear notice. (Q3)
- **BUD-5** Each cap closes by itself: using up the Builder calls doesn't stop the model.
- **BUD-6** A call is charged once. Settling or releasing it again changes nothing.
- **BUD-7** Each cap is announced once.
- **BUD-8** A failed call is charged what it reported using. Only a call that used nothing is free. A call stopped partway is charged at least its estimate, and a retried call is charged for every try (U3 rules COST-1 and COST-2, 2026-12-16).

## Logging (US-32)

- **LOG-1** The metadata log never holds prompts, answers, code or model output. Long text is cut to 200 characters as a safety net.
- **LOG-2** Content is written only while the debug setting is on, and only to the debug file.
- **LOG-3** A log failure never stops teaching, and the window reports it once.
- **LOG-4** The metadata log is kept across launches and never trimmed. (Q4)
- **LOG-5 (new)** Each launch deletes the debug file before anything can be written to it, whether or not debug is on. (Q5)
- **LOG-6 (new)** If the file can't be deleted, Pi starts anyway, shows the log notice once, and writes no debug content for that session. (Q6)
- **LOG-7 (new)** Each launch starts with a `pi-started` line: Pi's version, the model provider, and whether it is demo mode. (Q7)
- **LOG-8 (new)** The debug setting's help text reads: "Also writes prompts, model output and your answers to a separate log on this machine, for debugging. Pi deletes that log the next time it starts. Off by default." (Q5)
