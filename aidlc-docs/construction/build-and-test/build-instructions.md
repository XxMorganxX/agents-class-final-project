# Build Instructions

## What you need

- Node.js 24.15 or later (or 22.22.2+) and npm 11
- macOS for the installed app. Demo mode and the tests also run on Linux
- An API key only for real use, not for demo mode or the tests. Claude Code, logged in, for real use

## From source

```bash
npm run setup     # installs the locked packages, then Electron
npm run typecheck
npm run lint
npm run demo      # builds the app and opens it in demo mode
```

**Expected:** typecheck and lint print no errors, and a "Set up Vibe Killer" window opens. The built files are in `.vite/build/`, and a packaged copy is in `out/`.

## Mac app

```bash
npm run install:mac                                        # build and install Pi.app
bash scripts/install-mac.sh --skip-setup --no-install      # build only, into out/
npm run dist:mac                                           # build out/Pi.dmg only
```

The install replaces an earlier `Pi.app`. It keeps your `.env`, which is in `~/Library/Application Support/Pi/`.

## If it fails

- **Electron is missing:** run `npm run setup` again. Plain `npm ci --ignore-scripts` doesn't download it.
- **"missing from .env":** the app was started outside demo mode without a key. Add one, or use `npm run demo`.
- **"port is already in use":** another copy is running. Close it first.
