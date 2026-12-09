// Loads .env for the opt-in live suite only. Unit tests never read .env.
import { existsSync } from "node:fs";
import { resolve } from "node:path";

const envPath = resolve(process.cwd(), ".env");
if (existsSync(envPath)) {
  process.loadEnvFile(envPath);
}
if (!process.env["ANTHROPIC_API_KEY"]) {
  throw new Error("The live suite needs ANTHROPIC_API_KEY in .env (see .env.example).");
}
