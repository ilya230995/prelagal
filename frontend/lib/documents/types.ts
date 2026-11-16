// The document manifest (shared/documents.json, read at build time) and the client-side interface
// every document type implements. Mirrors backend/app/documents.

import type { Block } from "../blocks";

export type FieldDef = { key: string; name: string; hint: string; optional: boolean };

export type DocumentDef = {
  id: string;
  kind: "nda" | "generic";
  name: string;
  description: string;
  useWhen: string;
  template: string; // repo-relative path of the standard terms
  parties?: string[]; // field keys of the two signing parties (generic only)
  fields?: FieldDef[]; // generic only
};

export type Manifest = { documents: DocumentDef[] };

/** Build-time data the page passes to the client: the manifest plus each document's template text. */
export type DocumentSources = { manifest: Manifest; templates: Record<string, string> };

/** Client counterpart of the backend's DocumentSpec. `values` is opaque outside the module. */
export interface DocumentModule {
  id: string;
  name: string;
  pdfFilename: string;
  /** Starting values for a newly chosen document, from the values the server carried over. */
  initialValues(carried: unknown): unknown;
  /** Merge a validated `fields` patch from the server. */
  applyUpdates(values: unknown, updates: unknown): unknown;
  buildBlocks(values: unknown): Block[];
}

export const isRecord = (x: unknown): x is Record<string, unknown> =>
  typeof x === "object" && x !== null && !Array.isArray(x);
