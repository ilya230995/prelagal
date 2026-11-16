import { describe, expect, it } from "vitest";
import { defaultValues, type NdaValues } from "../nda";
import { applyPatch, createNdaModule } from "./nda";
import { loadSourcesSync } from "./testSources";

describe("applyPatch", () => {
  const base = { ...defaultValues(), party1: { name: "Ann", title: "CEO", company: "", address: "" } };

  it("applies valid updates and merges parties field by field", () => {
    const next = applyPatch(base, {
      purpose: "Partnership talks",
      termKind: "continues",
      confidentialityYears: 5,
      effectiveDate: "2026-12-01",
      party1: { company: "Acme" },
      party2: { name: "Bob", address: "bob@x.com" },
    });
    expect(next.purpose).toBe("Partnership talks");
    expect(next.termKind).toBe("continues");
    expect(next.confidentialityYears).toBe(5);
    expect(next.effectiveDate).toBe("2026-12-01");
    expect(next.party1).toEqual({ name: "Ann", title: "CEO", company: "Acme", address: "" });
    expect(next.party2).toEqual({ name: "Bob", title: "", company: "", address: "bob@x.com" });
  });

  it("leaves fields that the patch doesn't mention untouched", () => {
    expect(applyPatch(base, { governingLaw: "Delaware" })).toEqual({ ...base, governingLaw: "Delaware" });
    expect(applyPatch(base, {})).toEqual(base);
  });

  it("ignores non-object patches and parties, and does not mutate its input", () => {
    const snapshot = structuredClone(base);
    for (const p of [null, undefined, "x", 3, ["a"]]) expect(applyPatch(base, p)).toBe(base);
    expect(applyPatch(base, { party1: "Bob", party2: ["x"] })).toEqual(base);
    applyPatch(base, { purpose: "new", party1: { name: "Zed" } });
    expect(base).toEqual(snapshot);
  });
});

describe("createNdaModule", () => {
  const sources = loadSourcesSync();
  const doc = sources.manifest.documents.find((d) => d.id === "mutual-nda")!;
  const nda = createNdaModule(doc, sources.templates["mutual-nda"]);

  it("starts from defaults overlaid with the server's values", () => {
    const v = nda.initialValues({ effectiveDate: "2026-11-16", governingLaw: "Delaware", party1: { company: "Acme" } }) as NdaValues;
    expect(v.effectiveDate).toBe("2026-11-16");
    expect(v.governingLaw).toBe("Delaware");
    expect(v.party1).toEqual({ name: "", title: "", company: "Acme", address: "" });
    expect(v.termKind).toBe("expires");
  });

  it("renders the existing NDA document", () => {
    const blocks = nda.buildBlocks(nda.applyUpdates(nda.initialValues({}), { purpose: "Talks" }));
    expect(blocks[0]).toEqual({ type: "title", text: "Mutual Non-Disclosure Agreement" });
    expect(blocks).toContainEqual({ type: "labeled", label: "Purpose", lines: ["Talks"] });
    expect(nda.pdfFilename).toBe("Mutual-NDA.pdf");
  });
});
