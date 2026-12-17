# Business Rules: U1a Project Skeleton and Contracts

## Config values (US-33, NFR-7.2)

- **CFG-1** Pi validates its config before it does anything else. One invalid value stops the launch.
- **CFG-2** The message names every problem found. Problems with single settings are reported first; the rules between settings (CFG-4 to CFG-12) are checked once every setting is valid by itself.
- **CFG-3** An unknown setting is a problem, so a typo can't silently fall back to a default.

## Rules between settings

| Rule | Must hold | Why |
|---|---|---|
| **CFG-4** | Builder-checked card limit ≥ plain card limit | A check only adds time |
| **CFG-5** | Agent run limit ≥ Builder-checked card limit | Otherwise a run waiting for the Builder is cut off early |
| **CFG-6** | Builder call limit ≤ Builder-checked card limit | A check can't outlast its card |
| **CFG-7** | One retry delay for each retry | No retry runs without a delay |
| **CFG-8** | Each reservation ≤ the model spending cap | Otherwise no call could ever start |
| **CFG-9** | At most one retest | US-25 |
| **CFG-10** | Hook script limit is shorter than the hook entry's timeout; the entry command prints nothing and ends with `exit 0` | Pi never disturbs Claude Code (US-07) |
| **CFG-11** | Debug log file differs from the metadata log file | Student content never mixes into the metadata log (US-32) |
| **CFG-12** | Concept ids are unique, test-command patterns are valid, window minimums fit the window, and text uses only placeholders its caller fills | The value would otherwise fail later, during a session |

## One home for settings

- **SRC-1** A prompt or tunable number outside `config.ts` fails a test.
- **SRC-2** A line may opt out with a `config-ok:` comment that gives a reason. This is only for a value we wouldn't tune, such as a drawing size.

## Boundary checks (NFR-5.6)

- **CHK-1** Every hook payload, IPC message, model reply and lesson component is checked against its schema before use.
- **CHK-2** A failed check returns the problems. It never throws, whatever the input.
- **CHK-3** A rejected message is dropped and logged with its kind and the path of the first field that failed. The value is never logged.
- **CHK-4** Hook payloads may carry extra fields, because Claude Code adds them between versions. IPC messages have fixed shapes.

## Model choice

- **MOD-1** Haiku 5.5 is the default. OpenAI `gpt-6-luna` is used when `PI_MODEL_PROVIDER=openai`, or when only an OpenAI key is set.
- **MOD-2** Text the student sees says "model" rather than "Haiku", because either provider may be running. The line that shows the cost names the model that ran: "Haiku", or "Model" on OpenAI. This holds for the session summary (U4 Question 1) and the footer (U6), 2026-12-16.

## Product scope

- **SCP-1** U7 (videos) is dropped: its 2026-12-10 cutoff passed with no core unit approved. The video cap stays in the config as an unused seam, and no window setting offers videos.
