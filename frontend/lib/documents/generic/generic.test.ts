import { describe, expect, it } from "vitest";
import type { Block } from "../../blocks";
import { BLANK } from "../../blocks";
import { loadSourcesSync } from "../testSources";
import type { DocumentDef } from "../types";
import { buildTermsBlocks } from "./blocks";
import { buildCoverPage } from "./coverPage";
import { plainText, splitHeader, toSegments } from "./inline";
import { createGenericModule } from "./module";
import { parseTemplate } from "./template";

const SOURCES = loadSourcesSync();
const GENERIC = SOURCES.manifest.documents.filter((d) => d.kind === "generic");

/** All visible text of a block list, for leak checks. */
function allText(blocks: Block[]): string[] {
  return blocks.flatMap((b) => {
    switch (b.type) {
      case "title":
      case "heading":
      case "footnote":
        return [b.text];
      case "paragraph":
        return b.segments.map((s) => s.text);
      case "clause":
        return [b.number, ...b.segments.map((s) => s.text)];
      case "labeled":
        return [b.label, ...b.lines];
      case "signatures":
        return [...b.header, ...b.rows.flat()];
    }
  });
}

describe("parseTemplate", () => {
  it("reads the title and nested items with their depth and marker", () => {
    const md = "# My Terms\n\n1. <span class=\"header_2\">One</span>\n    1. First.\n        a. Sub\n            i. Deeper\n\n2. Two\n";
    expect(parseTemplate(md)).toEqual({
      title: "My Terms",
      items: [
        { depth: 0, marker: "1", text: '<span class="header_2">One</span>' },
        { depth: 1, marker: "1", text: "First." },
        { depth: 2, marker: "a", text: "Sub" },
        { depth: 3, marker: "i", text: "Deeper" },
        { depth: 0, marker: "2", text: "Two" },
      ],
    });
  });

  it("joins continuation lines to the previous item", () => {
    expect(parseTemplate("1. Start\n   more text\n").items).toEqual([{ depth: 0, marker: "1", text: "Start more text" }]);
  });
});

describe("inline markup", () => {
  it("unwraps placeholder and anchor spans, keeps defined terms as written", () => {
    expect(plainText('<span class="orderform_link">Customer’s</span> <span id="4.1"></span>data')).toBe("Customer’s data");
    expect(plainText('<span class="coverpage_link" id="5.5.a">Customer</span>')).toBe("Customer");
  });

  it("strips links and autolinks to their text", () => {
    expect(plainText("see [commonpaper.com](https://commonpaper.com/x) and <https://a.b/c>")).toBe(
      "see commonpaper.com and https://a.b/c",
    );
  });

  it("turns **bold** into bold segments, including bold that wraps a placeholder", () => {
    expect(toSegments('A **cap is <span class="keyterms_link">General Cap Amount</span>.** B')).toEqual([
      { text: "A " },
      { text: "cap is General Cap Amount.", bold: true },
      { text: " B" },
    ]);
  });

  it("splits a leading header span", () => {
    expect(splitHeader('<span class="header_3" id="1.1">Access.</span>  Body text')).toEqual({
      title: "Access.",
      rest: "Body text",
    });
    expect(splitHeader("No header")).toEqual({ title: null, rest: "No header" });
  });
});

describe("buildTermsBlocks", () => {
  it("numbers sections, clauses and sub-items like the template's cross-references", () => {
    const { items } = parseTemplate(
      '# T\n1. <span class="header_2" id="1">Access</span>\n    1. <span class="header_3" id="1.1">Use.</span>  May use.\n        a. first;\n            i. deep\n    2. <span id="1.2"></span>Plain clause.\n2. Definitions\n',
    );
    expect(buildTermsBlocks(items)).toEqual([
      { type: "heading", text: "1. Access" },
      { type: "clause", number: "1.1", depth: 0, segments: [{ text: "Use. ", bold: true }, { text: "May use." }] },
      { type: "clause", number: "(a)", depth: 1, segments: [{ text: "first;" }] },
      { type: "clause", number: "(i)", depth: 2, segments: [{ text: "deep" }] },
      { type: "clause", number: "1.2", depth: 0, segments: [{ text: "Plain clause." }] },
      { type: "heading", text: "2. Definitions" },
    ]);
  });
});

describe.each(GENERIC.map((d) => [d.id, d] as const))("real template %s", (_, doc: DocumentDef) => {
  const markdown = SOURCES.templates[doc.id];
  const parsed = parseTemplate(markdown);
  const docModule = createGenericModule(doc, markdown);
  const filled = Object.fromEntries((doc.fields ?? []).map((f) => [f.key, `VALUE<${f.key}>`]));
  const blocks = docModule.buildBlocks(filled);

  it("parses every list line into an item", () => {
    const listLines = markdown.split("\n").filter((l) => /^ *(\d+|[a-z]+)\.\s/.test(l));
    expect(parsed.items).toHaveLength(listLines.length);
    expect(parsed.title).toBeTruthy();
  });

  it("leaves no markup in the rendered document", () => {
    const text = allText(blocks).join("\n").replaceAll(/VALUE<[a-z_]+>/g, "");
    expect(text).not.toMatch(/<\/?span|class=|\*\*|\]\(|<https?:/);
  });

  it("numbers level-1 clauses to match the template's own section ids", () => {
    const ids = [...markdown.matchAll(/^ {4}\d+\. <span[^>]*id="(\d+\.\d+)"/gm)].map((m) => m[1]);
    const numbers = new Set(blocks.flatMap((b) => (b.type === "clause" ? [b.number] : [])));
    for (const id of ids) expect(numbers).toContain(id);
  });

  it("shows every field on the cover page and the parties in the signature block", () => {
    for (const f of doc.fields ?? []) {
      expect(blocks).toContainEqual({ type: "labeled", label: f.name, lines: [`VALUE<${f.key}>`] });
    }
    const sig = blocks.find((b) => b.type === "signatures");
    const [p1, p2] = doc.parties ?? [];
    expect(sig).toMatchObject({ rows: expect.arrayContaining([["Company", `VALUE<${p1}>`, `VALUE<${p2}>`]]) });
  });
});

describe("buildCoverPage", () => {
  const doc = GENERIC.find((d) => d.id === "pilot-agreement")!;

  it("shows blanks for missing values and splits multi-line values", () => {
    const blocks = buildCoverPage(doc, { customer: "Beta\n\n  Corp ", notice_address: "" });
    expect(blocks).toContainEqual({ type: "labeled", label: "Customer", lines: ["Beta", "Corp"] });
    expect(blocks).toContainEqual({ type: "labeled", label: "Notice Address", lines: [BLANK] });
    expect(blocks[0]).toEqual({ type: "title", text: "Pilot Agreement" });
  });

  it("puts party names on one line in the signature block", () => {
    const sig = buildCoverPage(doc, { provider: "Acme\nInc", customer: "Beta" }).find((b) => b.type === "signatures");
    expect(sig).toMatchObject({ header: ["", "PROVIDER", "CUSTOMER"] });
    expect(sig && sig.type === "signatures" && sig.rows).toContainEqual(["Company", "Acme Inc", "Beta"]);
  });
});

describe("createGenericModule", () => {
  const doc = GENERIC.find((d) => d.id === "csa")!;
  const docModule = createGenericModule(doc, SOURCES.templates.csa);

  it("starts from the server's string values for its own fields only", () => {
    expect(docModule.initialValues({ provider: "Acme", effective_date: "March 1, 2027", bogus: "x", customer: 5 })).toEqual({
      provider: "Acme",
      effective_date: "March 1, 2027",
    });
    expect(docModule.initialValues(null)).toEqual({});
  });

  it("merges updates for known fields only", () => {
    expect(docModule.applyUpdates({ provider: "Acme" }, { customer: "Beta", nope: "x", dpa: 1 })).toEqual({
      provider: "Acme",
      customer: "Beta",
    });
    expect(docModule.applyUpdates({ provider: "Acme" }, null)).toEqual({ provider: "Acme" });
  });

  it("names the PDF after the document", () => {
    expect(docModule.pdfFilename).toBe("Cloud-Service-Agreement.pdf");
  });
});
