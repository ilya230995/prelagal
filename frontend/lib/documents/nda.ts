// The Mutual NDA as a DocumentModule: a thin adapter over lib/nda.ts (typed values, custom cover page).

import { buildDocument, defaultValues, type NdaValues, type Party } from "../nda";
import { isRecord, type DocumentDef, type DocumentModule } from "./types";

/** Field changes from a `fields` event. The backend validates every value (types, enums, year
 *  range, real dates, no blanks) and sends only valid keys, so the client just merges them. */
export type NdaPatch = Partial<Omit<NdaValues, "party1" | "party2">> & {
  party1?: Partial<Party>;
  party2?: Partial<Party>;
};

/** Merge a validated patch into the values; parties are merged field by field. */
export function applyPatch(v: NdaValues, patch: unknown): NdaValues {
  if (!isRecord(patch)) return v;
  const { party1, party2, ...fields } = patch as NdaPatch;
  return {
    ...v,
    ...fields,
    party1: isRecord(party1) ? { ...v.party1, ...party1 } : v.party1,
    party2: isRecord(party2) ? { ...v.party2, ...party2 } : v.party2,
  };
}

export function createNdaModule(doc: DocumentDef, terms: string): DocumentModule {
  return {
    id: doc.id,
    name: doc.name,
    pdfFilename: "Mutual-NDA.pdf",
    initialValues(carried) {
      // The server supplies the effective date (the user's today) with the carried-over values.
      return applyPatch(defaultValues(), carried);
    },
    applyUpdates(values, updates) {
      return applyPatch(values as NdaValues, updates);
    },
    buildBlocks(values) {
      return buildDocument(terms, values as NdaValues);
    },
  };
}
