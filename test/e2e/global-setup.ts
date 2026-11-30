/**
 * The e2e tests launch `electron .`, which runs package.json `main` (.vite/build/electron-main.cjs),
 * the production Vite build that `electron-forge package` leaves behind. `npm start` overwrites that
 * file with a dev build that loads the window from the Vite dev server (and deletes .vite/renderer),
 * so a direct `npx playwright test` after `npm start` would test the wrong thing. Fail fast instead.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export default function globalSetup(): void {
  const main = join(process.cwd(), ".vite", "build", "electron-main.cjs");
  const renderer = join(process.cwd(), ".vite", "renderer", "main_window", "index.html");
  const rebuild = "Run `npm run test:e2e`, which rebuilds the production app first.";
  if (!existsSync(main) || !existsSync(renderer)) throw new Error(`The production build is missing (.vite/build or .vite/renderer). ${rebuild}`);
  if (/http:\/\/localhost:\d+/.test(readFileSync(main, "utf8"))) throw new Error(`.vite/build holds the \`npm start\` dev build, which loads the window from a dev server. ${rebuild}`);
}
