// The auto-generated Cover Page for a generic document: key terms (one per field) and a two-party
// signature block. The standard terms refer to their Variables as defined on the Cover Page / Order
// Form / Key Terms / SOW; this one page stands in for all of them.

import { BLANK, linesOr, oneLine, type Block } from "../../blocks";
import type { DocumentDef } from "../types";

export type GenericValues = Record<string, string>;

export function buildCoverPage(doc: DocumentDef, values: GenericValues): Block[] {
  const fields = doc.fields ?? [];
  const [p1, p2] = (doc.parties ?? []).map((key) => fields.find((f) => f.key === key));
  const value = (key: string | undefined) => (key ? oneLine(values[key] ?? "") : "");

  return [
    { type: "title", text: doc.name },
    {
      type: "paragraph",
      segments: [
        {
          text: `This ${doc.name} consists of this Cover Page and the Common Paper ${doc.name} Standard Terms that follow. References in the Standard Terms to the Cover Page, Order Form, Key Terms, Business Terms or Statement of Work refer to this Cover Page, which controls if it conflicts with the Standard Terms.`,
        },
      ],
    },
    { type: "heading", text: "Key Terms" },
    ...fields.map(
      (f): Block => ({
        type: "labeled",
        label: f.name,
        lines: linesOr(values[f.key] ?? "", BLANK),
      }),
    ),
    {
      type: "paragraph",
      segments: [{ text: `By signing this Cover Page, each party agrees to enter into this ${doc.name}.` }],
    },
    {
      type: "signatures",
      header: ["", (p1?.name ?? "Party 1").toUpperCase(), (p2?.name ?? "Party 2").toUpperCase()],
      rows: [
        ["Signature", "", ""],
        ["Print Name", "", ""],
        ["Title", "", ""],
        ["Company", value(p1?.key), value(p2?.key)],
        ["Date", "", ""],
      ],
    },
  ];
}
