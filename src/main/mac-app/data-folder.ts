/**
 * SET-8: whether the app can create and write to its data folder. Electron keeps its
 * one-copy-at-a-time lock there, and asks for it before anything can be shown: in a folder it can't
 * write to, the lock fails just as if another copy were running, and the app closed with no message.
 */
import { accessSync, constants, mkdirSync } from "node:fs";

export function canWriteTo(folder: string): boolean {
  try {
    mkdirSync(folder, { recursive: true });
    accessSync(folder, constants.W_OK | constants.X_OK);
    return true;
  } catch {
    return false;
  }
}
