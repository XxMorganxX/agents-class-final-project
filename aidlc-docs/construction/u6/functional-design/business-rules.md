# Business Rules: U6 Desktop Shell and UI

"Q" refers to `plans/u3-u5-u6-design-questions.md`. Rules marked **new** differ from the existing code.

## Name

- **NAM-1 (new)** Everything a user reads says "Vibe Killer": the window, setup, notices, error messages, what the launcher prints in Claude Code, the plugin's description, the installer's messages and the README. (Alex, 2026-12-16, to match the video)
- **NAM-2 (new)** Names that other things depend on stay "pi": `/pi:start`, the plugin's id, `Pi.app`, the app's data folder, `~/.pi-sidecar`, `pi-hook.mjs`, the `PI_` settings, and the code. (Q4)
- **NAM-3 (new)** The agent is told it is Vibe Killer, so it doesn't call itself Pi on a card.

## Window

- **WIN-1** The window loads only the app's own files and can't open others. Web pages have no access to the computer. (US-10)
- **WIN-2** There is no box for free questions. (US-10)
- **WIN-3** A new card shows a badge. There is no system notification, and the window never takes focus. (US-16)
- **WIN-4 (new)** The footer says "Haiku" when Haiku is running and "Model" when OpenAI is. (SUM-2)
- **WIN-5 (new)** A refused message is logged with its name only if Pi knows it, and the field that failed, never a value. (CHK-3)
- **WIN-6 (new in Build and Test)** If the app refuses an answer, a skip or a typed result, the card says so and the student can go on to the next card.
- **WIN-7 (new, 2026-12-17)** The second half of a double-click does nothing if the card changed after the first. The keyboard works as before.
- **WIN-8 (new, 2026-12-17)** A panel closes when the student clicks beside it. Selecting text inside it and letting go outside doesn't close it.
- **WIN-9 (new, 2026-12-17)** Quitting also ends a `claude` check that ignores the request to stop.
- **WIN-10 (new, 2026-12-17)** Opening the app while it is already open brings its window to the front.

## Setup

- **SET-1** Continue works only when all four checks pass. A failed check says what is missing and how to fix it. (US-02)
- **SET-2** The hooks are shown exactly as they will be written, before anything is installed. (US-04)
- **SET-3 (new, 2026-12-17)** After the student presses Continue, the app doesn't go back to the setup screen by itself.
