# Build Instructions

## Scope and prerequisites

These instructions cover the bounded IPC-schema and Claude Code hook task, not a release build of all Pi units.

- macOS on Apple Silicon or Intel for the supported app packager.
- Node.js 24 (the repository `.nvmrc`), with npm.
- For tests and type checking, install locked dependencies without lifecycle scripts:

```bash
npm ci --ignore-scripts
```

- For Electron packaging, install the Electron binary with the repository setup script:

```bash
npm run setup
```

No model API key or other environment variable is needed for this task's schema, lint, typecheck, and unit/property checks.

## Validate the changed units

```bash
npm run typecheck
npm run lint
npm test
```

The repository does not define a standalone `build` script. TypeScript compilation is checked by `typecheck`; the CI workflow runs these three commands.

## Package the Mac app (optional; not run for this task)

The supported installer builds, signs, and installs `Pi.app`; it may replace a previously installed Pi app with the same bundle ID. For a build without installing the app:

```bash
bash scripts/install-mac.sh --skip-setup --no-install
```

This writes the packaged app under `out/`. To also produce a DMG without installing:

```bash
npm run dist:mac
```

The normal user-facing install is `npm run install:mac`. It installs `Pi.app` and manages Pi's `.env` under `~/Library/Application Support/Pi/`; do not run it solely to validate this schema change.

## Expected results

- Typecheck and lint exit successfully.
- `npm test` reports all unit and property tests passing.
- App packaging is separate from the task's CI checks and is not required to validate the IPC boundary.
