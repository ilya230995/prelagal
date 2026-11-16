// Document model for the Mutual NDA: form values -> structured blocks.
// Both the HTML preview and the PDF export render the same blocks, so they never drift.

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

export type Segment = { text: string; bold?: boolean };

export type Block =
  | { type: "title"; text: string }
  | { type: "heading"; text: string }
  | { type: "paragraph"; segments: Segment[] }
  | { type: "labeled"; label: string; segments: Segment[] }
  | { type: "clause"; number: string; segments: Segment[] }
  | { type: "signatures"; party1: Party; party2: Party }
  | { type: "footnote"; text: string };

const emptyParty: Party = { name: "", title: "", company: "", address: "" };

export function defaultValues(): NdaValues {
  return {
    purpose: "Evaluating whether to enter into a business relationship with the other party.",
    effectiveDate: "", // set to today after mount (see NdaCreator) to keep prerendering static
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

const BLANK = "__________";

export function formatDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  if (!iso || Number.isNaN(d.getTime())) return BLANK;
  return d.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
}

function years(n: number): string {
  const safe = Number.isFinite(n) && n > 0 ? n : 1;
  return `${safe} year${safe === 1 ? "" : "s"}`;
}

export function mndaTermText(v: NdaValues): string {
  return v.termKind === "expires"
    ? `${years(v.termYears)} from Effective Date`
    : "the period until terminated in accordance with the terms of this MNDA";
}

export function confidentialityText(v: NdaValues): string {
  return v.confidentialityKind === "perpetuity"
    ? "perpetuity"
    : `${years(v.confidentialityYears)} from Effective Date (and, in the case of trade secrets, until Confidential Information is no longer considered a trade secret under applicable laws)`;
}

/** Splits "**bold**" markers into segments. */
export function parseInline(text: string): Segment[] {
  return text
    .split(/(\*\*[^*]+\*\*)/g)
    .filter(Boolean)
    .map((part) =>
      part.startsWith("**") && part.endsWith("**")
        ? { text: part.slice(2, -2), bold: true }
        : { text: part },
    );
}

/** Replaces <span class="coverpage_link">Key</span> with the filled-in value and strips markdown links. */
export function fillTerms(markdown: string, v: NdaValues): string {
  const values: Record<string, string> = {
    Purpose: v.purpose.trim().replace(/[.\s]+$/, "") || BLANK, // used mid-sentence, so drop the trailing period
    "Effective Date": formatDate(v.effectiveDate),
    "MNDA Term": mndaTermText(v),
    "Term of Confidentiality": confidentialityText(v),
    "Governing Law": v.governingLaw.trim() || BLANK,
    Jurisdiction: v.jurisdiction.trim() || BLANK,
  };
  return markdown
    .replace(
      /<span class="coverpage_link">([^<]*)<\/span>/g,
      (_, key: string) => values[key.trim()] ?? key,
    )
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
}

export function buildDocument(termsMarkdown: string, v: NdaValues): Block[] {
  const blocks: Block[] = [
    { type: "title", text: "Mutual Non-Disclosure Agreement" },
    { type: "heading", text: "Using this Mutual Non-Disclosure Agreement" },
    {
      type: "paragraph",
      segments: parseInline(
        "This Mutual Non-Disclosure Agreement (the “MNDA”) consists of: (1) this Cover Page (“**Cover Page**”) and (2) the Common Paper Mutual NDA Standard Terms Version 1.0 (“**Standard Terms**”) identical to those posted at commonpaper.com/standards/mutual-nda/1.0. Any modifications of the Standard Terms should be made on the Cover Page, which will control over conflicts with the Standard Terms.",
      ),
    },
    { type: "labeled", label: "Purpose", segments: [{ text: v.purpose.trim() || BLANK }] },
    { type: "labeled", label: "Effective Date", segments: [{ text: formatDate(v.effectiveDate) }] },
    {
      type: "labeled",
      label: "MNDA Term",
      segments: [
        {
          text:
            v.termKind === "expires"
              ? `Expires ${years(v.termYears)} from Effective Date.`
              : "Continues until terminated in accordance with the terms of the MNDA.",
        },
      ],
    },
    {
      type: "labeled",
      label: "Term of Confidentiality",
      segments: [
        {
          text:
            v.confidentialityKind === "perpetuity"
              ? "In perpetuity."
              : `${years(v.confidentialityYears)} from Effective Date, but in the case of trade secrets until Confidential Information is no longer considered a trade secret under applicable laws.`,
        },
      ],
    },
    {
      type: "labeled",
      label: "Governing Law & Jurisdiction",
      segments: [
        { text: `Governing Law: ${v.governingLaw.trim() || BLANK}` },
        { text: `\nJurisdiction: ${v.jurisdiction.trim() || BLANK}` },
      ],
    },
    {
      type: "labeled",
      label: "MNDA Modifications",
      segments: [{ text: v.modifications.trim() || "None." }],
    },
    {
      type: "paragraph",
      segments: [
        {
          text: "By signing this Cover Page, each party agrees to enter into this MNDA as of the Effective Date.",
        },
      ],
    },
    { type: "signatures", party1: v.party1, party2: v.party2 },
    { type: "heading", text: "Standard Terms" },
  ];

  for (const raw of fillTerms(termsMarkdown, v).split(/\n\s*\n/)) {
    const para = raw.trim();
    if (!para || para.startsWith("#")) continue; // skip the "# Standard Terms" heading
    const clause = para.match(/^(\d+)\.\s+([\s\S]*)$/);
    if (clause) {
      blocks.push({
        type: "clause",
        number: `${clause[1]}.`,
        segments: parseInline(clause[2].replace(/\s*\n\s*/g, " ")),
      });
    } else {
      blocks.push({ type: "footnote", text: para.replace(/\*\*/g, "") });
    }
  }
  return blocks;
}

/** Today's date as a local yyyy-mm-dd string (client-only). */
export function todayIso(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
