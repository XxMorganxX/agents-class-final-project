# Tech Stack Decisions: U1a Project Skeleton and Contracts

| Area | Decision | Reason |
|---|---|---|
| Runtime | Node 24.15.0, pinned in `.nvmrc` | Meets the version `package.json` requires |
| Language | TypeScript 5.9.3, one project per process | The lint tools don't support TypeScript 7 yet |
| App | Electron with Electron Forge and Vite; React window | `docs/technical-environment.md` |
| Schemas | TypeBox | One definition gives both the type and the runtime check; pi uses it too |
| Agent library | pi 1.4.0, imported by one file only | Swappable behind `TutorModel`; see the accepted risk in `nfr-requirements.md` |
| Models | Claude Haiku 5.5 by default, OpenAI `gpt-6-luna` supported | Both run through pi, so the rest of Pi doesn't change |
| Tests | Vitest, Testing Library, Playwright for the real window | `docs/technical-environment.md` |

## Property-based testing framework (PBT-09, blocking)

**fast-check 4.10.2 with Vitest.** It supports custom generators (`test/support/arbitraries.ts`), shrinks failing cases, replays from a seed and runs inside Vitest. CI uses a fixed seed. **PBT-09: compliant.**
