/**
 * Pi's own record of setup choices, in its app-data folder (FR-1.3, US-03): the repo the student
 * chose, so a later launch watches the same folder. Never written anywhere else.
 */
import { join } from "node:path";
import { Type } from "typebox";
import { CONFIG, type PiConfig } from "../../shared/config";
import { check } from "../../shared/schemas";
import type { FileSystem } from "../ports";

const StoredSetup = Type.Object({ repoRoot: Type.String({ minLength: 1 }) });

export interface AppDataStoreDeps {
  readonly fs: FileSystem;
  readonly appDataDir: string;
  readonly config?: Readonly<PiConfig>;
}

export class AppDataStore {
  private readonly path: string;

  constructor(private readonly deps: AppDataStoreDeps) {
    this.path = join(deps.appDataDir, (deps.config ?? CONFIG).setup.storeFileName);
  }

  /** The stored repo, or undefined when none was stored or the file can't be read. */
  async loadRepo(): Promise<string | undefined> {
    try {
      const stored = check(StoredSetup, JSON.parse(await this.deps.fs.readText(this.path)));
      return stored.ok ? stored.value.repoRoot : undefined;
    } catch {
      return undefined;
    }
  }

  /** False when the choice couldn't be written. */
  async saveRepo(repoRoot: string): Promise<boolean> {
    try {
      await this.deps.fs.writeFile(this.path, JSON.stringify({ repoRoot }));
      return true;
    } catch {
      return false;
    }
  }
}
