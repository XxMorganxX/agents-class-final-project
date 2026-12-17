# Business Logic Model: U2 Builder Pairing and Setup

## From Claude Code to Pi

1. Claude Code runs the hook script and passes it the event.
2. The script reads the file that names Pi's port and token. No file means Pi isn't running, so it exits.
3. It keeps the fields Pi uses, sends them, and exits without waiting. **(new)**
4. Pi checks the token, then the event against the schema for its kind, and answers.
5. Pi drops a second copy of an event it just received, recognized by its id. Without an id, the event is handled. **(new)**
6. The event goes to U1b's intake, which checks the session and the project folder.

If Pi is busy, for example reading a long transcript (up to about 52 ms at 49 MB, U1b), the operating system holds the event until Pi reads it. The script has already left, so Claude Code doesn't wait. That is why the limit needs no extra allowance for transcripts.

## Two edits to one file, close together

Both edits become events and reach the session. If Pi picks them up in one go, its list of changed files names the file once (EVT-6), and Pi reads the file as it is then, which includes both changes. Neither change is lost.

**The one real repeat that could still be dropped** is a second `Stop` for the same prompt within 2 seconds, with the same closing message and the same `stop_hook_active`. That needs another hook of the student's to keep Claude going twice in a row, with Claude ending on the same words. No file change would be lost, only the second "turn ended" and any test run made in those 2 seconds.

## Launch and quit

1. Read `.env`. A missing key stops the launch.
2. Replace Pi's copy of the hook script if hooks are installed and the copy is out of date. **(new)**
3. Start the server, then write the runtime file with the real port and a new token. Until then every request is refused.
4. At quit, stop the server, then delete the runtime file.

## Installing and removing

| Situation | What remove does |
|---|---|
| The file is exactly as Pi wrote it, and one existed before | Puts the backup's bytes back |
| The file is exactly as Pi wrote it, and Pi created it | Deletes the file |
| The student changed it since | Takes out only Pi's entries |
| No Pi entries | Nothing, and says none were found |

## Testable properties (PBT-01, advisory)

| Component | Property | Kind |
|---|---|---|
| C6 | Install then remove gives back the same bytes, for any settings file | Round trip (PBT-02) |
| C6 | Merging changes no other key or hook; merging twice equals merging once | Invariant (PBT-03) |
| C5 | Exactly the events that match the schema are handed on | Invariant (PBT-03) |
| C5 | A name or value chosen by the sender never reaches the log (**new**) | Invariant (PBT-03) |
| C8 | When events carry ids, sending each one twice gives the same Builder events as sending it once (**new**) | Invariant (PBT-03) |
| C8 | Events with different ids, or with none, are never treated as copies, even if everything else is equal (**new**) | Invariant (PBT-03) |

The hook script has no property test: each run starts a process, so example tests cover it.
