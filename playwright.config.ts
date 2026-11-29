import { defineConfig } from "@playwright/test";

// End-to-end tests drive the real Electron app (built by `electron-forge package`, run with fakes).
export default defineConfig({
  testDir: "test/e2e",
  testMatch: "**/*.e2e.ts",
  timeout: 60_000,
  workers: 1,
  reporter: "list",
});
