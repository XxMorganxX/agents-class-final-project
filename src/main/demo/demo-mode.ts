/**
 * Demo mode (D-2): `PI_FAKE_MODEL=1` runs Pi with a scripted TutorModel and BuilderBridge, so the
 * whole loop and every card type can be seen without an API key or a Claude Code login. The
 * composition root is the only importer of `src/main/demo/`.
 */
import { join } from "node:path";
import { CONFIG, type PiConfig } from "../../shared/config";

export function isDemoMode(env: Readonly<Record<string, string | undefined>>, config: Readonly<PiConfig> = CONFIG): boolean {
  return env[config.demo.envFlag] === "1";
}

/** The bundled read-only demo repo (`resources/demo-repo`) under the app's root folder. */
export function demoRepoRoot(appRoot: string, config: Readonly<PiConfig> = CONFIG): string {
  return join(appRoot, ...config.demo.repoDir);
}
