# NFR Requirements: U1a Project Skeleton and Contracts

| ID | Requirement | Source | How it is checked |
|---|---|---|---|
| U1a-N1 | Every boundary value is checked against a schema; rejected ones are logged without their content | NFR-5.6, NFR-4.2 | Unit and property tests |
| U1a-N2 | Window code can't import main-process code, Node or Electron | NFR-5.1, NFR-5.2 | Lint rules, with their own tests |
| U1a-N3 | Subprocesses start with an argument list and no shell; only `ports.ts` may start one | NFR-5.7 | Lint rules, with their own tests |
| U1a-N4 | Model, Builder, disk, subprocess and clock sit behind contracts | NFR-7.1 | Type checks; the suite runs on fakes |
| U1a-N5 | Every prompt and limit is in one module | NFR-7.2 | The config scan test |
| U1a-N6 | Unit tests never call a real model | NFR-8.2 | Live tests have separate commands |
| U1a-N7 | A fresh macOS clone sets up with one documented command on Node 24.15.0 | NFR-6.1 | CI, and a teammate's fresh setup (AC-6) |
| U1a-N8 | Typecheck, lint, and unit and property tests run on every push | NFR-8 | GitHub Actions |
| U1a-N9 | The four end-to-end tests are run by hand in Build and Test | NFR-8.1 | Build and Test summary |

**Not applicable:** scaling and uptime (one user, one laptop). Latency limits are set here as config values and enforced in U3 and U2.

## Accepted risk: dependency advisories

On 2026-12-16 `npm audit` reports 13 advisories (3 critical, 2 high, 8 moderate), 6 of them in shipped packages. The critical ones trace to `cross-spawn`, through the pi agent library. The advisories listed for `cross-spawn` concern Windows, and Pi runs only on macOS. A high-severity one is in `undici`, which also ships with Pi and isn't limited to Windows: a server Pi connects to could exhaust its memory. Pi connects only to the chosen model provider. The fix for both is pi 1.10.0. Pi stays on 1.4.0 for this release, because changing the agent library on the deadline would leave no time to re-test live teaching. The upgrade is the first task after release.
