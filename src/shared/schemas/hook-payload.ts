/**
 * Claude Code hook payloads (FR-1.5, US-06). Only the fields Pi uses are required; extra fields are
 * allowed so a newer Claude Code payload isn't rejected. The shapes follow the documented hook input
 * (common fields session_id, transcript_path, cwd, hook_event_name). Real Claude Code 2.1.332 payloads are
 * recorded in test/fixtures/hooks/recorded/ (U1b); they also carry prompt_id, effort, tool_use_id,
 * duration_ms, background_tasks and session_crons, which Pi ignores.
 */
import { Type, type Static } from "typebox";

const Common = {
  session_id: Type.String(),
  cwd: Type.String({ minLength: 1 }),
  permission_mode: Type.Optional(Type.String()),
};

export const PostToolUsePayload = Type.Object({
  ...Common,
  hook_event_name: Type.Literal("PostToolUse"),
  transcript_path: Type.Optional(Type.String()),
  tool_name: Type.String({ minLength: 1 }),
  tool_input: Type.Record(Type.String(), Type.Unknown()),
  tool_response: Type.Optional(Type.Unknown()),
});
export type PostToolUsePayload = Static<typeof PostToolUsePayload>;

export const StopPayload = Type.Object({
  ...Common,
  hook_event_name: Type.Literal("Stop"),
  /** readTurnDetails reads the end-of-turn message and test runs from here. */
  transcript_path: Type.String({ minLength: 1 }),
  stop_hook_active: Type.Optional(Type.Boolean()),
  /** Claude's end-of-turn text. Present in Claude Code 2.1.332 (recorded); older versions leave it out. */
  last_assistant_message: Type.Optional(Type.String()),
});
export type StopPayload = Static<typeof StopPayload>;

export const UserPromptSubmitPayload = Type.Object({
  ...Common,
  hook_event_name: Type.Literal("UserPromptSubmit"),
  transcript_path: Type.Optional(Type.String()),
  prompt: Type.String(),
});
export type UserPromptSubmitPayload = Static<typeof UserPromptSubmitPayload>;

/** The Claude Code session ended (spike/slash-pi): Pi ends its own session for the bound session. */
export const SessionEndPayload = Type.Object({
  ...Common,
  hook_event_name: Type.Literal("SessionEnd"),
  transcript_path: Type.Optional(Type.String()),
  reason: Type.Optional(Type.String()),
});
export type SessionEndPayload = Static<typeof SessionEndPayload>;

export const HookPayload = Type.Union([PostToolUsePayload, StopPayload, UserPromptSubmitPayload, SessionEndPayload]);
export type HookPayload = Static<typeof HookPayload>;

export const HOOK_EVENT_NAMES = ["PostToolUse", "Stop", "UserPromptSubmit"] as const;
export type HookEventName = (typeof HOOK_EVENT_NAMES)[number];
