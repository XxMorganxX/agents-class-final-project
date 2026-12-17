/**
 * C6 Hook Installer, the pure half (component-methods.md C6; property-tested): which entries Pi adds
 * to Claude Code's user settings, and how they are merged in and taken out again.
 *
 * Claude Code's settings shape: `hooks.<EventName>` is a list of matcher groups, each
 * `{ matcher?, hooks: [{ type: "command", command, timeout? }] }`. Pi adds one group per event
 * (FD rule 9) and recognises its own hooks by the script they run (`isPiEntry`, INS-2).
 *
 * Rules that keep the user's settings exactly as they were (FR-1.7, US-04, US-05):
 * - Nothing is mutated; new objects are built, and every key keeps its place.
 * - Keys are copied with `Object.fromEntries` and spread, never assigned, so a key named
 *   `__proto__` (which JSON.parse keeps as an ordinary key) stays an ordinary key.
 * - Removal takes out Pi's hooks wherever they are, then drops only the containers it emptied:
 *   a group, an event list, and `hooks` itself. A user's own empty group stays.
 */
import { CONFIG, type PiConfig } from "../../shared/config";
import { HOOK_EVENT_NAMES, type HookEntryPreview, type HookEventName } from "../../shared/schemas";
import { fillTemplate } from "../../shared/template";

export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };
export type HookStatus = "installed" | "not-installed" | "partial";

export function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Wraps a string in single quotes for sh, so any path (spaces, quotes, `$`, backticks) is one literal argument. */
export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/** Pi's copy of the hook script in this data folder, as a hook command writes it. */
export function quotedScript(appDataDir: string, config: Readonly<PiConfig> = CONFIG): string {
  return shellQuote(`${appDataDir.replace(/\/+$/, "")}/${config.hookInstaller.scriptFileName}`);
}

/** The exact entries Pi adds (FD rule 9). The command never holds the token or the port. */
export function piHookEntries(appDataDir: string, config: Readonly<PiConfig> = CONFIG): HookEntryPreview[] {
  const script = quotedScript(appDataDir, config);
  return HOOK_EVENT_NAMES.map((event): HookEntryPreview => {
    const command = fillTemplate(config.hookInstaller.entryCommand, { script, event });
    return event === "PostToolUse" ? { event, matcher: config.hookInstaller.postToolUseMatcher, command } : { event, command };
  });
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Exactly the command Pi writes, with any folder: how a copy from an older version or a moved data folder is found. */
function piCommandPattern(config: Readonly<PiConfig>): RegExp {
  const script = `('(?:[^']|'\\\\'')*/${escapeRegExp(config.hookInstaller.entryMarker)}')`;
  let seen = false;
  const source = config.hookInstaller.entryCommand
    .split(/(\{\{script\}\}|\{\{event\}\})/)
    .map((part) => {
      if (part === "{{event}}") return `(?:${HOOK_EVENT_NAMES.join("|")})`;
      if (part !== "{{script}}") return escapeRegExp(part);
      if (seen) return "\\1";
      seen = true;
      return script;
    })
    .join("");
  return new RegExp(`^${source}$`);
}

/**
 * One of Pi's own hook handlers (INS-2): a command hook that runs `script` (this Pi's copy, as
 * `quotedScript` gives it), or whose whole command is the one Pi writes. A student's own hook with a
 * similar file name is neither.
 */
export function isPiEntry(entry: unknown, config: Readonly<PiConfig> = CONFIG, script?: string): boolean {
  if (!isJsonObject(entry) || entry.type !== "command" || typeof entry.command !== "string") return false;
  return (script !== undefined && entry.command.includes(`node ${script}`)) || piCommandPattern(config).test(entry.command);
}

/**
 * Why Pi won't touch this settings value, or undefined when it can. The file must be an object;
 * `hooks`, if present, an object; and each of Pi's three events under it, if present, a list.
 * Other events are left as they are, whatever they hold.
 */
export function settingsShapeProblem(value: unknown): string | undefined {
  if (!isJsonObject(value)) return "the settings file must hold a JSON object";
  if (!Object.hasOwn(value, "hooks")) return undefined;
  const hooks = value.hooks;
  if (!isJsonObject(hooks)) return "`hooks` must be an object";
  for (const event of HOOK_EVENT_NAMES) {
    if (Object.hasOwn(hooks, event) && !Array.isArray(hooks[event])) return `\`hooks.${event}\` must be a list`;
  }
  return undefined;
}

/**
 * Adds Pi's entries, one group per event, after the user's own groups. Pi's earlier entries are taken
 * out first, so installing again never adds a second copy. Expects a value `settingsShapeProblem` accepts.
 */
export function mergePiHooks(settings: JsonObject, entries: readonly HookEntryPreview[], config: Readonly<PiConfig> = CONFIG, script?: string): JsonObject {
  const problem = settingsShapeProblem(settings);
  if (problem !== undefined) throw new Error(`mergePiHooks: ${problem}`);
  const base = removePiHooks(settings, config, script).settings;
  const hooks: JsonObject = isJsonObject(base.hooks) ? base.hooks : {};

  const additions = new Map<string, JsonValue[]>();
  for (const entry of entries) {
    const handler: JsonObject = { type: "command", command: entry.command, timeout: config.hookInstaller.entryTimeoutSeconds };
    const group: JsonObject = entry.matcher === undefined ? { hooks: [handler] } : { matcher: entry.matcher, hooks: [handler] };
    additions.set(entry.event, [...(additions.get(entry.event) ?? []), group]);
  }

  const existing = Object.entries(hooks).map(([event, groups]): [string, JsonValue] =>
    additions.has(event) ? [event, [...(groups as JsonValue[]), ...(additions.get(event) ?? [])]] : [event, groups],
  );
  const added = [...additions.entries()].filter(([event]) => !Object.hasOwn(hooks, event));
  const nextHooks = Object.fromEntries([...existing, ...added]) as JsonObject;
  return replaceKey(base, "hooks", nextHooks);
}

/** Takes out every Pi hook, and only the containers that removal emptied. */
export function removePiHooks(settings: JsonObject, config: Readonly<PiConfig> = CONFIG, script?: string): { settings: JsonObject; removed: number } {
  if (!Object.hasOwn(settings, "hooks") || !isJsonObject(settings.hooks)) return { settings, removed: 0 };
  let removed = 0;
  const events: [string, JsonValue][] = [];
  for (const [event, groups] of Object.entries(settings.hooks)) {
    if (!Array.isArray(groups)) {
      events.push([event, groups]);
      continue;
    }
    let removedHere = 0;
    const kept: JsonValue[] = [];
    for (const group of groups) {
      if (!isJsonObject(group) || !Array.isArray(group.hooks)) {
        kept.push(group);
        continue;
      }
      const handlers = group.hooks.filter((handler) => !isPiEntry(handler, config, script));
      const taken = group.hooks.length - handlers.length;
      removedHere += taken;
      if (taken === 0) kept.push(group);
      else if (handlers.length > 0) kept.push(replaceKey(group, "hooks", handlers));
    }
    removed += removedHere;
    if (removedHere === 0 || kept.length > 0) events.push([event, removedHere === 0 ? groups : kept]);
  }
  if (removed === 0) return { settings, removed: 0 };
  const hooks = Object.fromEntries(events) as JsonObject;
  if (events.length === 0) return { settings: withoutKey(settings, "hooks"), removed };
  return { settings: replaceKey(settings, "hooks", hooks), removed };
}

/** How many Pi hooks the settings hold. */
export function countPiEntries(settings: JsonObject, config: Readonly<PiConfig> = CONFIG, script?: string): number {
  return removePiHooks(settings, config, script).removed;
}

/**
 * installed: each of the three events has Pi's hook (PostToolUse under Pi's matcher, so Pi hears
 * every Edit and Write). not-installed: none has. partial: anything between. With `script`, only
 * hooks that run that copy count as installed (INS-7): another folder's copy never reaches this Pi.
 */
export function piHookStatus(settings: JsonObject, config: Readonly<PiConfig> = CONFIG, script?: string): HookStatus {
  const hooks = isJsonObject(settings.hooks) ? settings.hooks : {};
  const runsScript = (handler: JsonValue) => script === undefined || (isJsonObject(handler) && String(handler.command).includes(script));
  const has = (event: HookEventName, matcherOk: (group: JsonObject) => boolean, handlerOk: (handler: JsonValue) => boolean = () => true) => {
    const groups = Object.hasOwn(hooks, event) ? hooks[event] : undefined;
    return Array.isArray(groups) && groups.some((g) => isJsonObject(g) && Array.isArray(g.hooks) && g.hooks.some((h) => isPiEntry(h, config, script) && handlerOk(h)) && matcherOk(g));
  };
  const found = HOOK_EVENT_NAMES.filter((event) =>
    has(event, (group) => event !== "PostToolUse" || group.matcher === config.hookInstaller.postToolUseMatcher, runsScript),
  ).length;
  const any = HOOK_EVENT_NAMES.some((event) => has(event, () => true));
  if (found === HOOK_EVENT_NAMES.length) return "installed";
  return any ? "partial" : "not-installed";
}

/**
 * Serialises settings the way the file was written: its indent and its final newline. A file on one
 * line stays on one line. A file Pi creates gets the configured indent and a final newline.
 */
export function formatSettings(settings: JsonObject, like: string | undefined, config: Readonly<PiConfig> = CONFIG): string {
  if (like === undefined) return `${JSON.stringify(settings, null, config.hookInstaller.defaultIndent)}\n`;
  const body = like.trimEnd();
  const indent = body.includes("\n") ? (/\n([ \t]+)\S/.exec(body)?.[1] ?? config.hookInstaller.defaultIndent) : "";
  return `${JSON.stringify(settings, null, indent)}${/\r?\n$/.test(like) ? "\n" : ""}`;
}

function replaceKey<T extends JsonObject>(object: T, key: string, value: JsonValue): JsonObject {
  if (!Object.hasOwn(object, key)) return Object.fromEntries([...Object.entries(object), [key, value]]) as JsonObject;
  return Object.fromEntries(Object.entries(object).map(([k, v]) => (k === key ? [k, value] : [k, v]))) as JsonObject;
}

function withoutKey(object: JsonObject, key: string): JsonObject {
  return Object.fromEntries(Object.entries(object).filter(([k]) => k !== key)) as JsonObject;
}
