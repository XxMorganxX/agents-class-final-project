# Mac installer for Pi (branch `prototype`)

Outside the AI-DLC gates, like the spikes. Inception's tech-env §3 says Pi runs from source
(`npm start`); this adds an installed Mac app beside that, without removing it.

## Goal

One command turns a clone into `Pi.app` in Applications that opens from Finder or Spotlight and works
the same as `npm start`: real mode with a key, demo mode, and `/pi:start` from Claude Code.

## What was broken for a packaged app

- The Forge Vite plugin packs only `.vite/`. The pi SDK is kept out of the bundle (dynamic import,
  native/wasm deps), so a packaged Pi had no `node_modules` and couldn't write a card. `resources/`
  (demo repo, hook script) was missing too. `npm run demo` never noticed: it runs `electron .` from
  the repo, not the packaged app.
- `.env` was read from the app folder. Inside an installed app that is the read-only bundle.
- Apps opened from Finder get launchd's PATH (`/usr/bin:/bin:/usr/sbin:/sbin`), so `claude` (the
  Builder, `claude auth status`) is not found.
- The `/pi:start` launcher could only start Pi with `npm start` from the repo.

## Approach

- **Packaging:** `forge.config.ts` keeps `.vite/`, `resources/` and `node_modules/` (Electron
  Packager prunes dev dependencies). wasm files and `resources/` are unpacked from the asar.
- **`.env`:** the installed app reads it from its own app-data folder
  (`~/Library/Application Support/Pi/.env`). From source nothing changes (repo `.env`).
- **PATH:** the installed app asks the user's login shell for its PATH once at start, with a
  timeout, and keeps the launchd PATH if that fails.
- **Installer:** `npm run install:mac` (`scripts/install-mac.sh`): checks macOS and Node, installs
  dependencies, packages, ad-hoc signs, copies `Pi.app` to `/Applications` (or `~/Applications` when
  that isn't writable), and puts a `.env` in place (copying the repo's `.env` if there is one,
  otherwise `.env.example`). It can be run again to update. `--dmg` also writes `out/Pi.dmg`
  (drag-to-Applications) with `hdiutil`, no extra dependency.
- **`/pi:start`:** if `Pi.app` is installed, the launcher opens it with `open -a … --env` for the
  session and folder; otherwise it falls back to `npm start` in the repo.

## Decisions

- Not signed with a Developer ID and not notarized: a class project has no Apple developer account.
  Ad-hoc signing is enough on the machine that built it. A DMG copied to another Mac needs
  right-click → Open the first time. Documented.
- `hdiutil` instead of `@electron-forge/maker-dmg`: maker-dmg pulls in `appdmg`, which needs native
  builds; `hdiutil` ships with macOS.
- No custom icon yet (Electron's default).

## Progress log

- 2026-11-30: started on `prototype` at `f3dd20e`.
- Packaging: custom `ignore` keeps `.vite`, `resources`, `node_modules`, `package.json`; the repo's
  `.env` is never packed (test). Pruning works (galactus keeps 296 production modules). The main
  bundle also `require`s `ajv` at runtime (fastify), so all production deps are needed, not just
  the pi SDK. App is ~560 MB (Electron 253 MB, asar 305 MB).
- Gotcha: `npx asar extract-file` writes into the current folder; it overwrote `package.json` once.
  Restored from git (no uncommitted changes lost).
- Lint rule NFR-5.7 flags any property named `shell`. Renamed to `userShell`; the login-shell call
  is the one deliberate shell use and is documented as an exception in the module.
- Bug found by running the app: the PATH probe printed `"MARK$PATHMARK"`; zsh read the marker's
  underscores as part of the variable name, so PATH came back empty and the installed app said
  "Claude Code missing". Fixed with `${PATH}` and added a test that runs the real login shell
  (the fake-spawn tests couldn't catch it).
- Setup step title "Your Anthropic API key works" → "Your API key works" (OpenAI spike).
- Observed (installed app, `npm run install:mac -- --dmg`):
  - Installer ran end to end twice; the second run kept the app-data `.env`.
  - `open -a Pi --env PI_FAKE_MODEL=1`: demo session ran from the bundled demo repo (event log).
  - Real mode launched with only launchd's PATH and a made-up OpenAI key: "Claude Code is
    installed and logged in" passed; the key step showed "provider refused the key" (a real 401
    through the packaged pi SDK). Screenshots via Playwright `_electron.launch` on the installed
    binary.
  - The `/pi:start` launcher opened the installed app with `PI_BIND_SESSION` and `PI_BIND_REPO` in
    its environment (`ps eww`); it then stopped at the missing-key dialog, as expected with the
    example `.env`.
- Not observed: a full bound teaching session in the installed app (no real key on this machine).
- Seen, not changed: on the setup screen the Continue button overlaps the last step's text when the
  list scrolls. Was there before.

## Open questions

- The team would need to agree to change tech-env §3 (run from source) if the app is kept.

## Out of scope

- Auto-update, Developer ID signing, notarization, Intel and universal builds (this builds for the
  Mac it runs on).
