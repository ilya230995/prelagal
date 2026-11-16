import { readFile } from "node:fs/promises";
import path from "node:path";

// The template lives in the repo-level /templates directory (single source of truth).
const TEMPLATE_PATH = path.join(process.cwd(), "..", "templates", "Mutual-NDA.md");

export async function getMutualNdaTerms(): Promise<string> {
  return readFile(TEMPLATE_PATH, "utf8");
}
