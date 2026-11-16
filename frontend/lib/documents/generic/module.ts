import type { Block } from "../../blocks";
import { isRecord, type DocumentDef, type DocumentModule } from "../types";
import { buildTermsBlocks } from "./blocks";
import { buildCoverPage, type GenericValues } from "./coverPage";
import { parseTemplate } from "./template";

/** Keep only string values for this document's fields. */
function pickStrings(keys: Set<string>, x: unknown): GenericValues {
  if (!isRecord(x)) return {};
  return Object.fromEntries(Object.entries(x).filter(([k, v]) => keys.has(k) && typeof v === "string")) as GenericValues;
}

export function createGenericModule(doc: DocumentDef, templateMarkdown: string): DocumentModule {
  const keys = new Set((doc.fields ?? []).map((f) => f.key));
  // The standard terms don't depend on values, so they're parsed once.
  const terms: Block[] = [{ type: "heading", text: "Standard Terms" }, ...buildTermsBlocks(parseTemplate(templateMarkdown).items)];

  return {
    id: doc.id,
    name: doc.name,
    pdfFilename: `${doc.name.replace(/\s+/g, "-")}.pdf`,
    initialValues(carried) {
      // The server supplies defaults (e.g. today's Effective Date) with the carried-over values.
      return pickStrings(keys, carried);
    },
    applyUpdates(values, updates) {
      return { ...(values as GenericValues), ...pickStrings(keys, updates) };
    },
    buildBlocks(values) {
      return [...buildCoverPage(doc, values as GenericValues), ...terms];
    },
  };
}
