import { readFile } from "node:fs/promises";
import path from "node:path";
import { cacheLife } from "next/cache";

// The template lives in the repo-level /templates directory (single source of truth).
const TEMPLATE_PATH = path.join(process.cwd(), "..", "templates", "Mutual-NDA.md");

export async function getMutualNdaTerms(): Promise<string> {
  "use cache";
  cacheLife("max");
  return readFile(TEMPLATE_PATH, "utf8");
}
