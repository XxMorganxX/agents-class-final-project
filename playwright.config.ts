import { defineConfig } from "@playwright/test";

// End-to-end tests drive the real Electron app from source: `electron .` on the production Vite
// build in .vite/ (which `npm run test:e2e` rebuilds with `electron-forge package`), run with fakes
// in demo mode. The packaged bundle in out/ isn't used. global-setup.ts refuses a stale dev build.
export default defineConfig({
  testDir: "test/e2e",
  testMatch: "**/*.e2e.ts",
  globalSetup: "./test/e2e/global-setup.ts",
  timeout: 60_000,
  workers: 1,
  reporter: "list",
});
