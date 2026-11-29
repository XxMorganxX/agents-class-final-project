/**
 * Reads `.env` (C7, FR-8.1, US-01). Main process only: the key never reaches the window.
 *
 * The file is parsed with Node's own dotenv parser into a local object. `process.env` is never
 * changed, so no subprocess (`claude -p`, `claude auth status`) can inherit Pi's key and bill it
 * instead of the student's own Claude login (U1a open issue). A missing file, an unreadable one and
 * an empty key all come back as the same Result, naming the variable and never a value.
 */
import { parseEnv } from "node:util";
import { err, ok, type Result } from "../shared/result";
import type { FileSystem } from "./ports";

export interface EnvValues {
  readonly anthropicApiKey: string;
  /** Unused in the spike (U7 is out of scope). */
  readonly videoEngineDir?: string;
}

export interface EnvProblem {
  readonly missing: "ANTHROPIC_API_KEY";
}

const KEY = "ANTHROPIC_API_KEY";
const VIDEO = "VIDEO_ENGINE_DIR";

export async function readEnv(path: string, fs: FileSystem): Promise<Result<EnvValues, EnvProblem>> {
  let values: Record<string, string | undefined>;
  try {
    values = parseEnv(await fs.readText(path)) as Record<string, string | undefined>;
  } catch {
    return err({ missing: KEY });
  }
  const key = values[KEY]?.trim() ?? "";
  if (key === "") return err({ missing: KEY });
  const video = values[VIDEO]?.trim() ?? "";
  return ok(video === "" ? { anthropicApiKey: key } : { anthropicApiKey: key, videoEngineDir: video });
}
