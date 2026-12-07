import { defineConfig } from "vitest/config";

// Unit and property tests. Live tests (real model, real `claude -p`) and the e2e test never run here.
const neverInUnitRun = ["test/live/**", "test/e2e/**", "node_modules/**", ".vite/**", "out/**"];

export default defineConfig({
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "node",
          environment: "node",
          setupFiles: ["test/setup/isolate-home.ts", "test/setup/fast-check.ts"],
          include: ["src/**/*.test.ts", "test/**/*.test.ts"],
          exclude: neverInUnitRun,
        },
      },
      {
        extends: true,
        test: {
          name: "dom",
          environment: "jsdom",
          setupFiles: ["test/setup/isolate-home.ts", "test/setup/dom.ts", "test/setup/fast-check.ts"],
          include: ["src/**/*.test.tsx", "test/**/*.test.tsx"],
          exclude: neverInUnitRun,
        },
      },
    ],
  },
});
