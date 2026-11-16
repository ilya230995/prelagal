import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Block } from "./blocks";
import { buildDocument, clampYears, defaultValues, type NdaValues } from "./nda";

const TERMS = readFileSync(path.join(__dirname, "..", "..", "templates", "Mutual-NDA.md"), "utf8");

const values = (over: Partial<NdaValues> = {}): NdaValues => ({
  ...defaultValues(),
  effectiveDate: "2026-11-16",
  governingLaw: "Delaware",
  jurisdiction: "New Castle, DE",
  ...over,
});

const clauses = (blocks: Block[]) =>
  blocks.flatMap((b) => (b.type === "clause" ? [{ n: b.number, text: b.segments.map((s) => s.text).join("") }] : []));
const clause = (blocks: Block[], n: number) => clauses(blocks).find((c) => c.n === `${n}.`)!.text;
const allText = (blocks: Block[]) =>
  blocks
    .map((b) =>
      b.type === "clause" || b.type === "paragraph"
        ? b.segments.map((s) => s.text).join("")
        : b.type === "labeled"
          ? b.lines.join("\n")
          : b.type === "signatures"
            ? b.rows.flat().join("\n")
            : "text" in b
              ? b.text
              : "",
    )
    .join("\n");

describe("template anchors", () => {
  it("renders all 11 clauses with no unresolved placeholders or HTML", () => {
    const blocks = buildDocument(TERMS, values());
    expect(clauses(blocks)).toHaveLength(11);
    const text = allText(blocks);
    expect(text).not.toMatch(/<span|<\/span>|\u0000|coverpage_link/);
  });

  it("applies clause-specific wording (fails loudly if the template text changes)", () => {
    const text = clause(buildDocument(TERMS, values()), 5);
    expect(text).toContain("and expires 1 year after the Effective Date");
    expect(text).not.toContain("expires at the end of the");
  });
});

describe("term wording", () => {
  it("reads correctly for 'continues until terminated' (no doubled 'the', no 'expires')", () => {
    const text = clause(buildDocument(TERMS, values({ termKind: "continues" })), 5);
    expect(text).toContain("and continues until terminated in accordance with the terms of this MNDA");
    expect(text).not.toMatch(/the the|expires/);
  });

  it("reads correctly for perpetuity", () => {
    const text = clause(buildDocument(TERMS, values({ confidentialityKind: "perpetuity" })), 5);
    expect(text).toContain("will survive in perpetuity");
    expect(text).not.toContain("for the perpetuity");
  });

  it("pluralises years", () => {
    expect(clause(buildDocument(TERMS, values({ termYears: 1 })), 5)).toContain("expires 1 year after");
    expect(clause(buildDocument(TERMS, values({ termYears: 3 })), 5)).toContain("expires 3 years after");
  });

  it("uses matching wording on the cover page", () => {
    const text = allText(buildDocument(TERMS, values({ termKind: "continues", confidentialityKind: "perpetuity" })));
    expect(text).toContain("Continues until terminated in accordance with the terms of the MNDA.");
    expect(text).toContain("In perpetuity.");
  });
});

describe("user input cannot alter the document structure", () => {
  const hostile = "Evaluate a deal.\n\n# Notes\n\n3. fake clause **bold** [link](http://x.test) <span class=\"coverpage_link\">Jurisdiction</span>";

  it("keeps the clause count and treats markdown literally", () => {
    const blocks = buildDocument(TERMS, values({ purpose: hostile }));
    expect(clauses(blocks)).toHaveLength(11);
    expect(blocks.filter((b) => b.type === "footnote")).toHaveLength(1);
    const c1 = clause(blocks, 1);
    expect(c1).toContain("**bold**"); // not turned into formatting
    expect(c1).toContain("[link](http://x.test)"); // link syntax preserved
    expect(c1).toContain("# Notes"); // text not dropped
  });

  it("does not bold user text", () => {
    const blocks = buildDocument(TERMS, values({ purpose: "**ZZQ**" }));
    const bold = blocks.flatMap((b) => (b.type === "clause" ? b.segments.filter((s) => s.bold) : []));
    expect(bold.some((s) => s.text.includes("ZZQ"))).toBe(false);
  });

  it("shows the same purpose on the cover page and in the clauses", () => {
    const blocks = buildDocument(TERMS, values({ purpose: "Review [Acme](x)." }));
    expect(allText(blocks)).toContain("Review [Acme](x).");
    expect(clause(blocks, 1)).toContain("Review [Acme](x) which");
  });

  it("drops the trailing period mid-sentence only", () => {
    const blocks = buildDocument(TERMS, values({ purpose: "Testing a deal." }));
    expect(clause(blocks, 2)).toContain("solely for the Testing a deal;");
  });
});

describe("blanks and defaults", () => {
  it("shows blank lines for empty required fields", () => {
    const text = allText(buildDocument(TERMS, values({ governingLaw: "", jurisdiction: "", purpose: "", effectiveDate: "" })));
    expect(text).toContain("Governing Law: __________");
    expect(clause(buildDocument(TERMS, values({ governingLaw: "" })), 9)).toContain("State of __________");
  });

  it("formats the effective date without timezone drift", () => {
    expect(allText(buildDocument(TERMS, values({ effectiveDate: "2026-01-01" })))).toContain("January 1, 2026");
  });

  it("builds signature rows once, with multi-line addresses preserved", () => {
    const sig = buildDocument(TERMS, values({ party1: { name: "A", title: "", company: "", address: "1 Main St\n\nSpringfield" }, party2: { name: "B", title: "", company: "", address: "" } })).find(
      (b) => b.type === "signatures",
    );
    expect(sig && sig.type === "signatures" && sig.rows.map((r) => r[0])).toEqual(["Signature", "Print Name", "Title", "Company", "Notice Address", "Date"]);
    expect(sig && sig.type === "signatures" && sig.rows[4][1]).toBe("1 Main St\nSpringfield");
  });
});

describe("clampYears", () => {
  it.each([
    [5, 5],
    [0, 1],
    [-3, 1],
    [1.5, 1],
    [101, 1],
    [Infinity, 1],
    [NaN, 1],
  ])("clampYears(%s) = %s", (input, expected) => expect(clampYears(input)).toBe(expected));
});
