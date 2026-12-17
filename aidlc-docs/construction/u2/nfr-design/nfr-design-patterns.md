# NFR Design Patterns: U2 Builder Pairing and Setup

| Pattern | Where | Meets |
|---|---|---|
| **Send and leave (new).** The script hands the request to the operating system and exits. The system delivers it even if Pi is busy | Both `pi-hook.mjs` files | U2-N1 to U2-N3, HKS-3 |
| **Small events (new).** Only the fields Pi uses are sent, so an event fits in the system's buffer whatever Claude wrote | Both `pi-hook.mjs` files | U2-N4, HKS-5 |
| **Hard stop.** A timer ends the script at 75 ms, and every error ends it quietly | Both `pi-hook.mjs` files | U2-N1, U2-N2, HKS-1, HKS-4 |
| **Answer first, work later.** The event is handed on only after the reply is finished, or after the script has gone | `HookServer` | U2-N2, SRV-3 |
| **Token before body.** Requests without the token are refused before anything is read | `HookServer` | U2-N5 |
| **Check by name, log by known name (new here).** Uses U1b's `checkHookPayload` and `hookEventLabel`, and U1a's `firstFailingField` | `HookServer.reject` | U2-N6, SRV-4 |
| **Drop the second copy (new).** The intake remembers the ids of each event for 2 seconds. Old and new scripts both send them, so a copy is found even when the two scripts differ. When an id is missing, the event is handled | `HookIntake` (U1b's file) | U2-N7, U2-N12, SRV-5, SRV-5a |
| **Keep the script current (new).** At launch, compare and replace Pi's own copy, through a temporary file that is renamed, so a hook never runs half a script | `HookInstaller`, called by `app.ts` | U2-N3, INS-6 |
| **Back up, then replace.** Exact backup first, then a temporary file renamed over the settings file | `HookInstaller` | U2-N10, INS-4, INS-5 |
| **Keys stay in memory.** `.env` is read into Pi's own memory, never into the environment other programs inherit | `env.ts` | U2-N8 |

**Why the copy check is in the intake, not the server:** the intake already handles events one at a time in order, so two copies can't pass each other.
