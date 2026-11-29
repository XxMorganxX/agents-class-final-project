import type { SpawnFn, SpawnOptions, SpawnResult } from "../../src/main/ports";

export interface SpawnCall {
  readonly command: string;
  readonly args: readonly string[];
  readonly options: SpawnOptions;
}

type Responder = (call: SpawnCall) => SpawnResult | Promise<SpawnResult>;

const SUCCESS: SpawnResult = { kind: "exited", exitCode: 0, stdout: "", stderr: "" };

/**
 * A SpawnFn that runs nothing. It records every call (so a test can check the exact argument array,
 * cwd and environment) and answers from a queue, then from a default result or responder.
 */
export class RecordedSpawns {
  readonly calls: SpawnCall[] = [];
  private readonly queue: SpawnResult[] = [];
  private readonly fallback: Responder;

  constructor(fallback: SpawnResult | Responder = SUCCESS) {
    this.fallback = typeof fallback === "function" ? fallback : () => fallback;
  }

  /** Queues one result for the next call. */
  respondWith(result: SpawnResult): this {
    this.queue.push(result);
    return this;
  }

  readonly spawn: SpawnFn = async (command, args, options) => {
    const call: SpawnCall = { command, args: [...args], options: { ...options } };
    this.calls.push(call);
    return this.queue.shift() ?? (await this.fallback(call));
  };
}
