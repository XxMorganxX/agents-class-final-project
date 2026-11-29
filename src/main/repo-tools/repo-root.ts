/**
 * Where the watched repo is. The student picks it in setup (U2's `chooseRepo`) and may change it
 * while Pi runs, so the repo tools, the reader and the Builder Bridge read it through a getter
 * instead of keeping a copy. A plain string is accepted for tests and fixed setups.
 */
export type RepoRootSource = string | (() => string | undefined);

export function currentRepoRoot(source: RepoRootSource): string | undefined {
  const root = typeof source === "function" ? source() : source;
  return typeof root === "string" && root.length > 0 ? root : undefined;
}
