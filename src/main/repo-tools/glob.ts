/**
 * Small glob matching for the repo tools (C13): `*` within one path segment, `**` across segments,
 * `?` for one character. Used by `find`, grep's file filter, and the secret-file patterns from
 * config (`repoTools.secretPatterns`). Pure.
 */

const REGEX_SPECIAL = /[.+^${}()|[\]\\]/g;

/**
 * The RegExp source matching the whole of a repo-relative path (or one segment) against `pattern`.
 * It never needs backtracking features, so a model-supplied glob can run on V8's linear engine
 * (repo-tools.ts, linear-regexp.ts).
 */
export function globSource(pattern: string): string {
  let source = "";
  for (let i = 0; i < pattern.length; i++) {
    const char = pattern[i] ?? "";
    if (char === "*") {
      if (pattern[i + 1] === "*") {
        // "**/" also matches nothing, so "**/*.js" finds files at the root too.
        if (pattern[i + 2] === "/") {
          source += "(?:.*/)?";
          i += 2;
        } else {
          source += ".*";
          i += 1;
        }
      } else {
        source += "[^/]*";
      }
    } else if (char === "?") {
      source += "[^/]";
    } else {
      source += char.replace(REGEX_SPECIAL, "\\$&");
    }
  }
  return `^${source}$`;
}

/** A RegExp for a trusted glob (config's secret patterns). Model-supplied globs go through `globSource` and the linear engine. */
export function globToRegExp(pattern: string, flags = ""): RegExp {
  return new RegExp(globSource(pattern), flags);
}

/**
 * One path segment matches a secret pattern, ignoring case (macOS file names are case-insensitive,
 * so `.ENV` opens `.env`). A pattern ending in `/` names a directory: the segment is that directory.
 */
export function isSecretSegment(segment: string, patterns: readonly string[]): boolean {
  if (segment === "" || segment === "." || segment === "..") return false;
  return patterns.some((pattern) => globToRegExp(pattern.replace(/\/+$/, ""), "i").test(segment));
}

/** Any segment of a repo-relative path is secret. */
export function isSecretPath(relativePath: string, patterns: readonly string[]): boolean {
  return relativePath.split("/").some((segment) => isSecretSegment(segment, patterns));
}
