// Document model for the Mutual NDA: values -> structured blocks (see blocks.ts).

import { BLANK, linesOr, oneLine, toLines, type Block, type Segment } from "./blocks";

export type Party = {
  name: string;
  title: string;
  company: string;
  address: string;
};

export type NdaValues = {
  purpose: string;
  effectiveDate: string; // ISO yyyy-mm-dd
  termKind: "expires" | "continues";
  termYears: number;
  confidentialityKind: "years" | "perpetuity";
  confidentialityYears: number;
  governingLaw: string;
  jurisdiction: string;
  modifications: string;
  party1: Party;
  party2: Party;
};

export const MAX_YEARS = 100;

const emptyParty: Party = { name: "", title: "", company: "", address: "" };

export function defaultValues(): NdaValues {
  return {
    purpose: "Evaluating whether to enter into a business relationship with the other party.",
    effectiveDate: "", // the server sends today's date when the NDA is chosen (NdaSpec.import_shared)
    termKind: "expires",
    termYears: 1,
    confidentialityKind: "years",
    confidentialityYears: 1,
    governingLaw: "",
    jurisdiction: "",
    modifications: "",
    party1: { ...emptyParty },
    party2: { ...emptyParty },
  };
}

export function clampYears(n: number): number {
  return Number.isInteger(n) && n >= 1 && n <= MAX_YEARS ? n : 1;
}

function formatDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  if (!iso || Number.isNaN(d.getTime())) return BLANK;
  return d.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
}

const years = (n: number) => `${clampYears(n)} year${clampYears(n) === 1 ? "" : "s"}`;

const TRADE_SECRETS = "trade secrets until Confidential Information is no longer considered a trade secret under applicable laws";

/** All wording that depends on the term options, in one place. The cover page and the
 *  standard-terms clauses read differently, so each gets its own phrasing. */
function wording(v: NdaValues) {
  const expires = v.termKind === "expires";
  const limited = v.confidentialityKind === "years";
  return {
    coverTerm: expires
      ? `Expires ${years(v.termYears)} from Effective Date.`
      : "Continues until terminated in accordance with the terms of the MNDA.",
    coverConfidentiality: limited
      ? `${years(v.confidentialityYears)} from Effective Date, but in the case of ${TRADE_SECRETS}.`
      : "In perpetuity.",
    clauseExpires: expires
      ? `and expires ${years(v.termYears)} after the Effective Date`
      : "and continues until terminated in accordance with the terms of this MNDA",
    clauseSurvive: limited
      ? `will survive for ${years(v.confidentialityYears)} after the Effective Date, but in the case of ${TRADE_SECRETS}`
      : "will survive in perpetuity",
  };
}

// Sentences in the template that embed a term and need clause-specific wording.
// Matched against the raw template; tests assert both anchors exist in the real file.
const SPAN = (key: string) => `<span class="coverpage_link">${key}</span>`;
const EXPIRES_ANCHOR = `and expires at the end of the ${SPAN("MNDA Term")}`;
const SURVIVE_ANCHOR = `will survive for the ${SPAN("Term of Confidentiality")}`;

const PLACEHOLDER = /<span class="coverpage_link">([^<]*)<\/span>/g;

/** "**bold**" markers -> segments. Applied to template text only, never to user input. */
function parseInline(text: string): Segment[] {
  return text
    .split(/(\*\*[^*]+\*\*)/g)
    .filter(Boolean)
    .map((part) =>
      part.startsWith("**") && part.endsWith("**")
        ? { text: part.slice(2, -2), bold: true }
        : { text: part },
    );
}

export function buildDocument(termsMarkdown: string, v: NdaValues): Block[] {
  const w = wording(v);
  const purpose = oneLine(v.purpose);
  const law = oneLine(v.governingLaw);
  const jurisdiction = oneLine(v.jurisdiction);
  const date = formatDate(v.effectiveDate);

  // Values for the template's remaining placeholders; inserted as plain text AFTER parsing.
  const values: Record<string, string> = {
    Purpose: purpose.replace(/\.+$/, "") || BLANK, // used mid-sentence: drop the trailing period
    "Effective Date": date,
    "Governing Law": law || BLANK,
    Jurisdiction: jurisdiction || BLANK,
  };

  const fillSegments = (segments: Segment[]): Segment[] =>
    segments.flatMap((seg) =>
      seg.text.split(/\u0000([^\u0000]*)\u0000/).map((piece, i) => ({
        ...seg,
        text: i % 2 === 1 ? (values[piece.trim()] ?? piece) : piece,
      })),
    ).filter((s) => s.text !== "");

  const partyRow = (label: string, pick: (p: Party) => string) => [
    label,
    pick(v.party1),
    pick(v.party2),
  ];

  const blocks: Block[] = [
    { type: "title", text: "Mutual Non-Disclosure Agreement" },
    { type: "heading", text: "Using this Mutual Non-Disclosure Agreement" },
    {
      type: "paragraph",
      segments: parseInline(
        "This Mutual Non-Disclosure Agreement (the “MNDA”) consists of: (1) this Cover Page (“**Cover Page**”) and (2) the Common Paper Mutual NDA Standard Terms Version 1.0 (“**Standard Terms**”) identical to those posted at commonpaper.com/standards/mutual-nda/1.0. Any modifications of the Standard Terms should be made on the Cover Page, which will control over conflicts with the Standard Terms.",
      ),
    },
    { type: "labeled", label: "Purpose", lines: [purpose || BLANK] },
    { type: "labeled", label: "Effective Date", lines: [date] },
    { type: "labeled", label: "MNDA Term", lines: [w.coverTerm] },
    { type: "labeled", label: "Term of Confidentiality", lines: [w.coverConfidentiality] },
    {
      type: "labeled",
      label: "Governing Law & Jurisdiction",
      lines: [`Governing Law: ${law || BLANK}`, `Jurisdiction: ${jurisdiction || BLANK}`],
    },
    {
      type: "labeled",
      label: "MNDA Modifications",
      lines: linesOr(v.modifications, "None."),
    },
    {
      type: "paragraph",
      segments: [
        { text: "By signing this Cover Page, each party agrees to enter into this MNDA as of the Effective Date." },
      ],
    },
    {
      type: "signatures",
      header: ["", "PARTY 1", "PARTY 2"],
      rows: [
        ["Signature", "", ""],
        partyRow("Print Name", (p) => oneLine(p.name)),
        partyRow("Title", (p) => oneLine(p.title)),
        partyRow("Company", (p) => oneLine(p.company)),
        partyRow("Notice Address", (p) => toLines(p.address).join("\n")),
        ["Date", "", ""],
      ],
    },
    { type: "heading", text: "Standard Terms" },
  ];

  // Parse the template (trusted) first; user values only enter as plain text afterwards.
  const template = termsMarkdown
    .replace(EXPIRES_ANCHOR, w.clauseExpires)
    .replace(SURVIVE_ANCHOR, w.clauseSurvive)
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1") // strip markdown links
    .replace(PLACEHOLDER, (_, key: string) => `\u0000${key}\u0000`);

  for (const raw of template.split(/\n\s*\n/)) {
    const para = raw.trim();
    if (!para || para.startsWith("#")) continue; // skip the "# Standard Terms" heading
    const clause = para.match(/^(\d+)\.\s+([\s\S]*)$/);
    if (clause) {
      blocks.push({
        type: "clause",
        number: `${clause[1]}.`,
        segments: fillSegments(parseInline(clause[2].replace(/\s*\n\s*/g, " "))),
      });
    } else {
      blocks.push({ type: "footnote", text: para.replace(/\*\*/g, "") });
    }
  }
  return blocks;
}
