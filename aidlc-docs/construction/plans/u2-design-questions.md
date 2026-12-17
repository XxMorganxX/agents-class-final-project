# Design Questions: U2 Builder Pairing and Setup

**Stories:** US-01, US-03, US-04, US-05, US-06, US-07. U2 also supports US-02 (U6 owns it) and the `claude auth status` part of US-09.
**Components:** C5 Hook Server, C6 Hook Installer, C7 Setup Checks, and the `/pi:start` plugin in `plugin/`

The answers feed U2's Functional Design (Questions 2 to 5) and NFR documents (Question 1). No option changes a screen, a window text or a step seen in the recorded demo.

## Question 1
How should the hook script send an event to Pi? Today it waits up to 75 ms for Pi's answer, and a busy laptop loses events (`u2-load-test-findings.md`).

A) Send it over a plain socket, exit as soon as the operating system has it, and keep the 75 ms limit (recommended: it lost no events in our Linux load runs and almost none in Morgan's on a Mac, and it is faster at every load; a longer limit gained nothing)

B) The same, with a 100 ms limit

C) Keep today's script and raise the limit to 150 ms (it still lost most events on an overloaded machine, and more runs pass 200 ms)

X) Other (please describe after [Answer]: tag below)

[Answer]: A. "For sending events, it makes sense for the script to hand it off for getting sent."

## Question 2
Claude Code gives the hook the whole text of every file it writes, and the script passes all of it to Pi. Pi only uses the file's path and reads the file itself. Should the script send only the fields Pi uses?

A) Yes (recommended: large files are lost today, because Pi refuses an event over 1 MB and a big one may not be sent within the limit; less of the student's code is passed around too)

B) No, keep sending everything

X) Other (please describe after [Answer]: tag below)

[Answer]: A. "We don't need literally everything, just the diff and what Pi is going to use. I guess that's not quite the diff, but what Pi uses, getting every event."

## Question 3
A laptop can have both ways of connecting: the three hooks that the setup screen installs, and the `/pi:start` plugin, which brings its own. Then Claude Code runs both and Pi receives every event twice. In a test that replayed our recorded session, that doubled the model runs from 3 to 6. What should Pi do?

A) Ignore the second copy of the same event when it arrives within 2 seconds (recommended: nothing for anyone to set up or remember, and it protects the $0.25 limit)

B) Change nothing, and tell people in the README to use only one of the two

X) Other (please describe after [Answer]: tag below)

[Answer]: A. "we need to make sure that two real edits in the same file that are close together will both count, and we're not dropping any of the real changes from our user." Also: "if someone has the hooks and the plugin, Pi needs to ignore the second copy of it, and then you can just add a test for that, probably."

## Question 4
Installing the hooks copies the hook script into Pi's data folder, and Pi never updates that copy. A laptop that already has Pi's hooks would keep the old script after this fix. How should it get the new one?

A) At each launch, if Pi's hooks are installed, Pi replaces its own copy when it is missing or out of date. It never touches `~/.claude/settings.json` for this (recommended: otherwise the demo laptop could still run the old script without anyone noticing)

B) Everyone removes and installs the hooks again by hand

X) Other (please describe after [Answer]: tag below)

[Answer]: A. "For laptops with the old script, we just need an update. [...] We just need to ship an update with it as necessary."

## Question 5
The `/pi:start` plugin works and the README explains it, but the requirements and stories describe only the three installed hooks (FR-1.4, FR-1.5, US-04). Should it become an official way to connect?

A) Yes: record it in the requirements, US-04 and US-06 as a second way, beside the installed hooks shown in the recording (recommended: the team already chose to keep its behavior in U1b Question 1, so this makes the documents match the product)

B) No: keep it in the repository, but label it experimental in the README

X) Other (please describe after [Answer]: tag below)

[Answer]: A. "We should have the plugin as the official way to connect, just so it's more unified." Clarified: "Yeah, I meant the main way." (See Follow-up below.)

# Follow-up (2026-12-17 UTC)

The answers were given by Alex on 2026-12-16 (evening, Eastern), in Alex's own words; the full message is in `audit.md`. They don't contradict each other.

- **Question 3** adds a condition: no real change may be dropped. Rules SRV-5 and SRV-5a were rewritten to compare the ids Claude Code gives each event, not the event's content.
- **Question 5** was asked again, because "the official way" could mean the main way or one of two equal ways. Alex answered: "Yeah, I meant the main way." So `/pi:start` is the main way to connect, and the installed hooks are the supported alternative. This goes further than option A as written ("a second way"). The code is the same, and the installed hooks shown in the recording keep working.
