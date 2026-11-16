import { readFile } from "node:fs/promises";
import path from "node:path";
import type { DocumentSources, Manifest } from "./documents/types";

// Build-time only (server component): the repo-level /shared manifest and /templates are the
// single source of truth for which documents exist and their standard terms.
const REPO = path.join(process.cwd(), "..");

export async function loadDocumentSources(): Promise<DocumentSources> {
  const manifest: Manifest = JSON.parse(await readFile(path.join(REPO, "shared", "documents.json"), "utf8"));
  const templates = Object.fromEntries(
    await Promise.all(
      manifest.documents.map(async (doc) => [doc.id, await readFile(path.join(REPO, doc.template), "utf8")] as const),
    ),
  );
  return { manifest, templates };
}
