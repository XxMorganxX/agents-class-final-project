# End-to-End Test Instructions

```bash
npm run test:e2e                  # on a Mac, or Linux with a screen
xvfb-run -a npm run test:e2e      # on Linux without a screen
```

This builds the app, opens the real window in demo mode with a throwaway data folder, and clicks through it. It takes about a minute.

| Test | What it checks |
|---|---|
| `demo-flow` | Setup, a Claude Code event, a card, an answer and its feedback |
| `every-card` | Every card type, the narrowest window, End session and the summary |
| `card-layout` | Long text and tall cards fit the window |
| `hardened-window` | The window has no access to the computer and can't open other pages |

**Expected:** 4 passed. Screenshots go to `design/actual/`, which Git ignores.

The model and Claude Code are scripted here, so these tests say nothing about the quality of real questions.
