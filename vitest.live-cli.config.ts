import { defineConfig } from "vitest/config";

// Opt-in live check for the CLI tutor spike: real `claude -p` on this machine's Claude Code login.
// Needs no API key (so it skips the live suite's .env loader). Uses the login's subscription quota.
// Run only with `npm run test:live:cli`. Never part of `npm test`.
export default defineConfig({
  test: {
    name: "live-cli",
    environment: "node",
    include: ["test/live/claude-cli-tutor.live.test.ts"],
    testTimeout: 120_000,
    fileParallelism: false,
  },
});
