// Test helper: the real manifest and templates, read the same way the page does at build time.

import { readFileSync } from "node:fs";
import path from "node:path";
import type { DocumentSources, Manifest } from "./types";

const REPO = path.join(__dirname, "..", "..", "..");

export function loadSourcesSync(): DocumentSources {
  const manifest: Manifest = JSON.parse(readFileSync(path.join(REPO, "shared", "documents.json"), "utf8"));
  const templates = Object.fromEntries(
    manifest.documents.map((d) => [d.id, readFileSync(path.join(REPO, d.template), "utf8")]),
  );
  return { manifest, templates };
}
