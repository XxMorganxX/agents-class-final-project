/**
 * Reads `.env` (C7, FR-8.1, US-01). Main process only: the key never reaches the window.
 *
 * The file is parsed with Node's own dotenv parser into a local object. `process.env` is never
 * changed, so no subprocess (`claude -p`, `claude auth status`) can inherit Pi's key and bill it
 * instead of the student's own Claude login (U1a open issue). A missing file, an unreadable one and
 * an empty key all come back as the same Result, naming the variable and never a value.
 *
 * Spike (spike/openai): Pi's model provider comes from `.env` too. `PI_MODEL_PROVIDER` picks one
 * and then requires that provider's key, so a typo never bills the other account. Left empty, the
 * first provider in config whose key is set is used.
 */
import { parseEnv } from "node:util";
import { CONFIG, type ModelProvider, type PiConfig } from "../shared/config";
import { err, ok, type Result } from "../shared/result";
import type { FileSystem } from "./ports";

export interface EnvValues {
  readonly provider: ModelProvider;
  readonly apiKey: string;
  /** Unused in the spike (U7 is out of scope). */
  readonly videoEngineDir?: string;
}

export type EnvProblem =
  | { readonly kind: "missing"; readonly variable: string }
  | { readonly kind: "unknown-provider"; readonly variable: string; readonly known: readonly ModelProvider[] };

const VIDEO = "VIDEO_ENGINE_DIR";

/**
 * Two things Node's parser gets wrong (SET-6): a byte-order mark, which some editors add, hides the first name,
 * and a value of only spaces makes it take the next line as the value.
 */
function tidy(text: string): string {
  return text.replace(/^\uFEFF/, "").replace(/=[ \t]+(?=\r?$)/gm, "=");
}

export async function readEnv(path: string, fs: FileSystem, config: Readonly<PiConfig> = CONFIG): Promise<Result<EnvValues, EnvProblem>> {
  const providers = config.model.providers;
  const known = Object.keys(providers) as ModelProvider[];
  const anyKey: EnvProblem = { kind: "missing", variable: known.map((p) => providers[p].apiKeyEnvVar).join(" or ") };
  let values: Record<string, string | undefined>;
  try {
    values = parseEnv(tidy(await fs.readText(path))) as Record<string, string | undefined>;
  } catch {
    return err(anyKey);
  }
  const read = (name: string) => values[name]?.trim() ?? "";
  const keyOf = (provider: ModelProvider) => read(providers[provider].apiKeyEnvVar);

  const chosen = read(config.model.providerEnvVar).toLowerCase();
  let provider: ModelProvider | undefined;
  if (chosen === "") {
    provider = known.find((p) => keyOf(p) !== "");
    if (provider === undefined) return err(anyKey);
  } else {
    provider = known.find((p) => p === chosen);
    if (provider === undefined) return err({ kind: "unknown-provider", variable: config.model.providerEnvVar, known });
    if (keyOf(provider) === "") return err({ kind: "missing", variable: providers[provider].apiKeyEnvVar });
  }

  const video = read(VIDEO);
  const found = { provider, apiKey: keyOf(provider) };
  return ok(video === "" ? found : { ...found, videoEngineDir: video });
}
