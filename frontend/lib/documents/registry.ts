import { createGenericModule } from "./generic/module";
import { createNdaModule } from "./nda";
import type { DocumentModule, DocumentSources } from "./types";

export type Registry = Map<string, DocumentModule>;

/** One docModule per manifest document, in manifest order. */
export function buildRegistry({ manifest, templates }: DocumentSources): Registry {
  return new Map(
    manifest.documents.map((doc) => {
      const template = templates[doc.id] ?? "";
      const docModule = doc.kind === "nda" ? createNdaModule(doc, template) : createGenericModule(doc, template);
      return [doc.id, docModule];
    }),
  );
}
