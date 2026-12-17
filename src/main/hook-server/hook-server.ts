/**
 * C5 Hook Server (FR-1.5, NFR-5.3, US-06, US-07): receives Claude Code hook events from
 * `pi-hook.mjs` on `127.0.0.1` only.
 *
 * - The token is checked in an `onRequest` hook, before the body is read: a request without this
 *   launch's token gets 401 whatever it asks for. The token is read through a getter, so the server
 *   can bind before the runtime file (which names the bound port) is written; until then nothing has
 *   a token and everything is refused.
 * - The body is checked against the schema for its own kind of event with `checkHookPayload()` (C2),
 *   never decoded, so model-free input can't change shape on the way in (U1a finding). 400 on failure.
 * - 202 goes out at once. The payload is handed on from `onResponse`, which runs after the reply
 *   has been written, so no teaching work ever sits between Claude Code and its answer.
 * - Every rejection is logged as metadata: a reason, the hook event name if Pi knows it and the field
 *   that failed (SRV-4), never the token, a path, the prompt or file contents.
 */
import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import { timingSafeEqual } from "node:crypto";
import type { AddressInfo } from "node:net";
import type { PiConfig } from "../../shared/config";
import { err, ok, type Result } from "../../shared/result";
import { Type, type Static } from "typebox";
import { check, checkHookPayload, firstFailingField, hookEventLabel, type HookPayload, type SchemaError } from "../../shared/schemas";
import type { EventLog } from "../event-log/event-log";

/** `/pi`'s request to follow one Claude Code session in one folder (spike/slash-pi). */
export const BindRequest = Type.Object(
  {
    sessionId: Type.String({ pattern: "^[A-Za-z0-9_-]{1,128}$" }),
    repoRoot: Type.String({ pattern: "^/", maxLength: 4096 }),
  },
  { additionalProperties: false },
);
export type BindRequest = Static<typeof BindRequest>;

export type HookServerStartError = "port-in-use" | "bind-failed";
export type HookRejection = "no-token" | "bad-token" | "bad-json" | "bad-schema" | "too-large" | "bad-media-type" | "not-found" | "error";

export interface HookServerDeps {
  readonly config: Readonly<PiConfig>;
  /** This launch's token, once the runtime file holds it. Undefined refuses every request. */
  readonly token: () => string | undefined;
  /** Called after the 202 is written. Must not throw; if it does, the error is logged. */
  readonly onPayload: (payload: HookPayload) => void;
  /** Binds Pi to a session (`/pi`). False when the folder can't be used. No route when absent. */
  readonly onBind?: (request: BindRequest) => Promise<boolean>;
  readonly log: EventLog;
  /** Overrides `config.hookServer.port`; 0 asks the OS for a free port (tests). */
  readonly port?: number;
}

export class HookServer {
  private server: FastifyInstance | undefined;
  private readonly accepted = new WeakMap<FastifyRequest, HookPayload>();

  constructor(private readonly deps: HookServerDeps) {}

  async start(): Promise<Result<{ port: number }, HookServerStartError>> {
    if (this.server !== undefined) return ok({ port: this.boundPort() });
    const { hookServer } = this.deps.config;
    const server = Fastify({ logger: false, bodyLimit: hookServer.bodyLimitBytes, forceCloseConnections: true });

    server.addHook("onRequest", async (request, reply) => {
      const rejection = this.tokenProblem(request.headers[hookServer.tokenHeader]);
      if (rejection === undefined) return;
      this.reject(rejection);
      await reply.code(401).send();
    });

    server.post(hookServer.path, async (request, reply) => {
      const checked = checkHookPayload(request.body);
      if (!checked.ok) {
        this.reject("bad-schema", request.body, checked.error);
        return reply.code(400).send(); // config-ok: an HTTP status code, not a tunable
      }
      this.accepted.set(request, checked.value);
      return reply.code(202).send();
    });

    const onBind = this.deps.onBind;
    if (onBind !== undefined) {
      server.post(this.deps.config.plugin.bindPath, async (request, reply) => {
        const checked = check(BindRequest, request.body);
        if (!checked.ok) {
          this.reject("bad-schema");
          return reply.code(400).send(); // config-ok: an HTTP status code, not a tunable
        }
        const bound = await onBind(checked.value).catch(() => false);
        this.deps.log.logEvent("session-bind", { bound });
        return reply.code(bound ? 200 : 422).send(); // config-ok: HTTP status codes, not tunables
      });
    }

    server.addHook("onResponse", async (request) => {
      const payload = this.accepted.get(request);
      if (payload === undefined) return;
      this.accepted.delete(request);
      try {
        this.deps.onPayload(payload);
      } catch (cause) {
        this.deps.log.logEvent("hook-handoff-failed", { hookEvent: payload.hook_event_name, error: cause instanceof Error ? cause.name : "unknown" });
      }
    });

    server.setNotFoundHandler(async (_request, reply) => {
      this.reject("not-found");
      return reply.code(404).send();
    });

    server.setErrorHandler(async (error: { statusCode?: number }, _request, reply) => {
      // config-ok: HTTP status codes, not tunables
      const status = typeof error.statusCode === "number" && error.statusCode >= 400 && error.statusCode < 600 ? error.statusCode : 500;
      // config-ok: HTTP status codes, not tunables
      this.reject(status === 413 ? "too-large" : status === 415 ? "bad-media-type" : status === 400 ? "bad-json" : "error");
      return reply.code(status).send();
    });

    try {
      await server.listen({ host: hookServer.host, port: this.deps.port ?? hookServer.port });
    } catch (cause) {
      await server.close().catch(() => undefined);
      const code = (cause as { code?: unknown }).code;
      this.deps.log.logEvent("hook-server-bind-failed", { code: typeof code === "string" ? code : "unknown" });
      return err(code === "EADDRINUSE" ? "port-in-use" : "bind-failed");
    }
    this.server = server;
    const port = this.boundPort();
    this.deps.log.logEvent("hook-server-started", { port });
    return ok({ port });
  }

  async stop(): Promise<void> {
    const server = this.server;
    this.server = undefined;
    if (server !== undefined) await server.close();
  }

  /** The bound address (tests check it is 127.0.0.1). */
  address(): AddressInfo | undefined {
    const address = this.server?.server.address();
    return typeof address === "object" && address !== null ? address : undefined;
  }

  private boundPort(): number {
    return this.address()?.port ?? 0;
  }

  private tokenProblem(header: string | string[] | undefined): HookRejection | undefined {
    if (typeof header !== "string" || header === "") return "no-token";
    const expected = this.deps.token();
    if (expected === undefined || expected === "") return "bad-token";
    const given = Buffer.from(header, "utf8");
    const wanted = Buffer.from(expected, "utf8");
    return given.length === wanted.length && timingSafeEqual(given, wanted) ? undefined : "bad-token";
  }

  private reject(reason: HookRejection, body?: unknown, problems?: readonly SchemaError[]): void {
    this.deps.log.logEvent("hook-rejected", { reason, hookEvent: hookEventLabel(body), ...(problems ? { field: firstFailingField(problems) } : {}) });
  }
}
