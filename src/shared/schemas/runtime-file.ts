/**
 * The runtime file C6 writes at each launch (mode 0600) and `pi-hook.mjs` reads (clarification 1).
 * The token is new each launch and never appears in settings.json. It is the hex encoding of
 * `config.runtimeFile.tokenBytes` random bytes.
 */
import { Type, type Static } from "typebox";
import { CONFIG } from "../config";

export const RuntimeFile = Type.Object(
  {
    port: Type.Integer({ minimum: 1, maximum: 65_535 }),
    token: Type.String({ pattern: "^[0-9a-f]+$", minLength: CONFIG.runtimeFile.tokenBytes * 2 }),
    pid: Type.Integer({ minimum: 1 }),
  },
  { additionalProperties: false },
);
export type RuntimeFile = Static<typeof RuntimeFile>;
