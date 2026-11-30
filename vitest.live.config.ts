import { defineConfig } from "vitest/config";

// Opt-in live suite: real Haiku through PiTutorModel and real `claude -p`. Costs money and needs .env.
// Run only with `npm run test:live`. Never part of `npm test`.
export default defineConfig({
  test: {
    name: "live",
    environment: "node",
    include: ["test/live/**/*.live.test.ts"],
    exclude: ["test/live/claude-cli-tutor.live.test.ts", "test/live/openai-provider.live.test.ts"],
    setupFiles: ["test/live/load-env.ts"],
    testTimeout: 120_000,
    fileParallelism: false,
    passWithNoTests: true,
  },
});
