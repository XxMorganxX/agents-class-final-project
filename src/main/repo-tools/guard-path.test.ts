import { posix } from "node:path";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { InMemoryFileSystem } from "../../../test/fakes";
import { CONFIG } from "../../shared/config";
import { globToRegExp, isSecretPath, isSecretSegment } from "./glob";
import { guardPath } from "./guard-path";

/** A small world: a repo with code, secrets and symlinks in and out, plus a folder outside it. */
function world(): InMemoryFileSystem {
  const fs = new InMemoryFileSystem({
    "/repo/src/hub.js": "export const hub = new Map();\n",
    "/repo/src/server.js": "import { hub } from './hub.js';\n",
    "/repo/.env": "ANTHROPIC_API_KEY=sk-not-real\n",
    "/repo/.env.local": "X=1\n",
    "/repo/keys/server.pem": "-----BEGIN-----\n",
    "/repo/.git/config": "[core]\n",
    "/repo/id_rsa": "private\n",
    "/repo/README.md": "# chat\n",
    "/outside/secret.txt": "not yours\n",
    "/repo-old/src/hub.js": "old\n",
  });
  fs.symlink("/outside", "/repo/link-out");
  fs.symlink("../outside/secret.txt", "/repo/link-out-file");
  fs.symlink(".env", "/repo/innocent.txt");
  fs.symlink("src/hub.js", "/repo/.env.alias");
  fs.symlink("src", "/repo/dirlink");
  fs.symlink("/repo/.git", "/repo/gitlink");
  return fs;
}

const realpath = (fs: InMemoryFileSystem) => (p: string) => fs.realpath(p);
const guard = (requested: string, fs = world()) => guardPath("/repo", requested, realpath(fs));

describe("guardPath", () => {
  it("allows a file inside the repo and returns its real path", () => {
    expect(guard("src/hub.js")).toEqual({ allowed: true, absolutePath: "/repo/src/hub.js" });
    expect(guard("/repo/src/../src/hub.js")).toEqual({ allowed: true, absolutePath: "/repo/src/hub.js" });
    expect(guard("dirlink/server.js")).toEqual({ allowed: true, absolutePath: "/repo/src/server.js" });
  });

  it("allows the repo root itself, for ls", () => {
    expect(guard("")).toEqual({ allowed: true, absolutePath: "/repo" });
    expect(guard(".")).toEqual({ allowed: true, absolutePath: "/repo" });
  });

  it("refuses a path that climbs out of the repo with ..", () => {
    expect(guard("../outside/secret.txt")).toEqual({ allowed: false, reason: "outside-repo" });
    expect(guard("src/../../outside/secret.txt")).toEqual({ allowed: false, reason: "outside-repo" });
  });

  it("refuses an absolute path outside the repo, including a look-alike sibling folder", () => {
    expect(guard("/outside/secret.txt")).toEqual({ allowed: false, reason: "outside-repo" });
    expect(guard("/repo-old/src/hub.js")).toEqual({ allowed: false, reason: "outside-repo" });
  });

  it("refuses a symlink that leads out of the repo", () => {
    expect(guard("link-out/secret.txt")).toEqual({ allowed: false, reason: "outside-repo" });
    expect(guard("link-out-file")).toEqual({ allowed: false, reason: "outside-repo" });
  });

  it("resolves .. after a symlink the way the OS does, not lexically", () => {
    // Lexically "link-out/../src/hub.js" is "src/hub.js"; physically it is /src/hub.js, outside the repo.
    expect(guard("link-out/../src/hub.js").allowed).toBe(false);
  });

  it("refuses secret files: .env*, *.pem, id_* and anything under .git/", () => {
    for (const path of [".env", ".env.local", "keys/server.pem", "id_rsa", ".git/config", ".git"]) {
      expect(guard(path), path).toEqual({ allowed: false, reason: "secret-file" });
    }
  });

  it("refuses a secret reached through an innocent-looking symlink, and a secret name that points at code", () => {
    expect(guard("innocent.txt")).toEqual({ allowed: false, reason: "secret-file" });
    expect(guard(".env.alias")).toEqual({ allowed: false, reason: "secret-file" });
    expect(guard("gitlink/config")).toEqual({ allowed: false, reason: "secret-file" });
  });

  it("matches secret names ignoring case, because macOS file names are case-insensitive", () => {
    expect(guard(".ENV")).toEqual({ allowed: false, reason: "secret-file" });
    expect(guard("KEYS/SERVER.PEM").allowed).toBe(false);
  });

  it("reports a missing file as not-found, and a missing file outside as outside-repo", () => {
    expect(guard("src/nope.js")).toEqual({ allowed: false, reason: "not-found" });
    expect(guard("../nowhere/x.js")).toEqual({ allowed: false, reason: "outside-repo" });
    expect(guard(".env.missing")).toEqual({ allowed: false, reason: "secret-file" });
  });

  it("refuses everything when the repo itself is missing", () => {
    expect(guardPath("/gone", "src/hub.js", realpath(world()))).toEqual({ allowed: false, reason: "not-found" });
  });

  it("refuses a path with a NUL byte instead of letting the OS cut it", () => {
    expect(guard("src/hub.js\u0000.png").allowed).toBe(false);
  });

  it("never throws, whatever realpath does", () => {
    const throwing = () => {
      throw new Error("boom");
    };
    expect(guardPath("/repo", "src/hub.js", throwing)).toEqual({ allowed: false, reason: "not-found" });
  });

  it("property: an allowed path exists, is inside the repo after every symlink, and has no secret part", () => {
    const fs = world();
    const segment = fc.constantFrom(
      "src", "hub.js", "server.js", ".env", ".env.local", "..", ".", "", "link-out", "link-out-file", "keys", "server.pem",
      ".git", "config", "id_rsa", "outside", "secret.txt", "dirlink", "gitlink", "innocent.txt", ".env.alias", "missing", "SRC", ".ENV", "repo", "repo-old",
    );
    const requested = fc.tuple(fc.constantFrom("", "/", "/repo/", "./", "../"), fc.array(segment, { maxLength: 6 })).map(([prefix, parts]) => prefix + parts.join("/"));
    fc.assert(
      fc.property(requested, (path) => {
        const result = guardPath("/repo", path, realpath(fs));
        if (!result.allowed) return;
        const joined = posix.isAbsolute(path) ? path : `/repo/${path}`;
        expect(result.absolutePath).toBe(fs.realpath(joined));
        expect(result.absolutePath === "/repo" || result.absolutePath.startsWith("/repo/")).toBe(true);
        const inside = posix.relative("/repo", result.absolutePath);
        expect(isSecretPath(inside, CONFIG.repoTools.secretPatterns)).toBe(false);
        expect(path.split("/").some((part) => isSecretSegment(part, CONFIG.repoTools.secretPatterns))).toBe(false);
      }),
      { numRuns: 2_000 },
    );
  });
});

describe("globToRegExp", () => {
  it("matches * within one segment, ** across segments and ? as one character", () => {
    expect(globToRegExp("*.js").test("hub.js")).toBe(true);
    expect(globToRegExp("*.js").test("src/hub.js")).toBe(false);
    expect(globToRegExp("**/*.test.js").test("test/a/hub.test.js")).toBe(true);
    expect(globToRegExp("**/*.test.js").test("hub.test.js")).toBe(true);
    expect(globToRegExp("id_?sa").test("id_rsa")).toBe(true);
  });

  it("treats regular-expression characters in the pattern literally", () => {
    expect(globToRegExp("a+b(1).js").test("a+b(1).js")).toBe(true);
    expect(globToRegExp("a+b(1).js").test("aab1.js")).toBe(false);
  });
});
