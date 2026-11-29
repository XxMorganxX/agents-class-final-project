/**
 * The path guard of the Repo Read Tools (C13, NFR-5.4, US-09). Pure given `realpath`, so it is
 * property-tested (dependency rule 3).
 *
 * A path is allowed only when all of these hold:
 * - it exists, and `realpath` (which resolves `..` and every symlink the way the OS does) puts it
 *   at the repo root or under it, compared on real paths, segment by segment;
 * - no segment of the real path, inside the repo, is a secret (`.env*`, `*.pem`, `id_*`, `.git/`);
 * - no segment of the path as requested is a secret either, so a symlink named `.env` is refused
 *   even when it points at ordinary code.
 *
 * The path is never normalised lexically before `realpath` sees it: `link/../x` must go to the
 * parent of the link's target, as it does on disk. Lexical normalising is used only to pick the
 * reason for a path that doesn't exist, which is refused either way.
 */
import { posix } from "node:path";
import { CONFIG } from "../../shared/config";
import { isSecretPath, isSecretSegment } from "./glob";

export type GuardRefusal = "outside-repo" | "secret-file" | "not-found";
export type GuardResult = { readonly allowed: true; readonly absolutePath: string } | { readonly allowed: false; readonly reason: GuardRefusal };

const refuse = (reason: GuardRefusal): GuardResult => ({ allowed: false, reason });

function isInside(root: string, path: string): boolean {
  return path === root || path.startsWith(root === "/" ? "/" : `${root}/`);
}

/** The part of an absolute `requested` path below `root`, as typed (no normalising), or undefined. */
function partBelow(root: string, requested: string): string | undefined {
  if (!posix.isAbsolute(requested)) return undefined;
  const prefix = root.endsWith("/") ? root : `${root}/`;
  return requested.startsWith(prefix) ? requested.slice(prefix.length) : undefined;
}

function tryRealpath(realpath: (p: string) => string, path: string): string | undefined {
  try {
    return realpath(path);
  } catch {
    return undefined;
  }
}

/**
 * `requested` is repo-relative or absolute. Returns the real absolute path when it is allowed.
 * Never throws.
 */
export function guardPath(
  repoRoot: string,
  requested: string,
  realpath: (p: string) => string,
  secretPatterns: readonly string[] = CONFIG.repoTools.secretPatterns,
): GuardResult {
  if (typeof requested !== "string" || requested.includes("\u0000") || !posix.isAbsolute(repoRoot)) return refuse("not-found");

  const realRoot = tryRealpath(realpath, repoRoot);
  if (realRoot === undefined) return refuse("not-found");

  // The repo's own folder names are the student's choice ("id_card_app"), so only the requested part
  // below the root is judged; an absolute path elsewhere is judged whole.
  const requestedPart = partBelow(repoRoot, requested) ?? partBelow(realRoot, requested) ?? requested;
  if (requestedPart.split("/").some((segment) => isSecretSegment(segment, secretPatterns))) return refuse("secret-file");

  const joined = posix.isAbsolute(requested) ? requested : requested === "" ? repoRoot : `${repoRoot}/${requested}`;
  const real = tryRealpath(realpath, joined);
  if (real === undefined) {
    // Doesn't exist (or can't be resolved). Refused; the lexical form only names the reason.
    const lexical = posix.normalize(joined);
    const lexicalRoot = posix.normalize(repoRoot);
    if (!isInside(lexicalRoot, lexical) && !isInside(realRoot, lexical)) return refuse("outside-repo");
    const inside = posix.relative(isInside(lexicalRoot, lexical) ? lexicalRoot : realRoot, lexical);
    return refuse(isSecretPath(inside, secretPatterns) ? "secret-file" : "not-found");
  }

  if (!isInside(realRoot, real)) return refuse("outside-repo");
  if (isSecretPath(posix.relative(realRoot, real), secretPatterns)) return refuse("secret-file");
  return { allowed: true, absolutePath: real };
}

/** The repo-relative form of an allowed path, with `/` separators and no leading `./` ("" is the root). */
export function repoRelative(realRoot: string, absolutePath: string): string {
  return posix.relative(realRoot, absolutePath);
}
