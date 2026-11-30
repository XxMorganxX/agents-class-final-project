import { defineConfig } from "vitest/config";

// Opt-in live check for the OpenAI provider spike (spike/openai). The refused-key check needs no
// key and costs nothing; the real-call checks run only with OPENAI_API_KEY in .env.
// Run only with `npm run test:live:openai`. Never part of `npm test`.
export default defineConfig({
  test: {
    name: "live-openai",
    environment: "node",
    include: ["test/live/openai-provider.live.test.ts"],
    testTimeout: 60_000,
    fileParallelism: false,
  },
});
