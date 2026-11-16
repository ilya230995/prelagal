import { describe, expect, it } from "vitest";
import { applyEvent, type DocState } from "./chatState";
import { buildRegistry } from "./documents/registry";
import { loadSourcesSync } from "./documents/testSources";

const registry = buildRegistry(loadSourcesSync());

describe("applyEvent", () => {
  it("has a module for every manifest document", () => {
    expect([...registry.keys()]).toHaveLength(11);
    expect(registry.get("mutual-nda")?.name).toBe("Mutual Non-Disclosure Agreement");
  });

  it("a document event chooses the document with the carried-over values", () => {
    const doc = applyEvent(null, { type: "document", id: "pilot-agreement", values: { provider: "Acme" } }, registry);
    expect(doc?.id).toBe("pilot-agreement");
    expect(doc?.values).toMatchObject({ provider: "Acme" });
  });

  it("a document event replaces the previous document and its values", () => {
    const pilot: DocState = { id: "pilot-agreement", values: { provider: "Acme", pilot_period: "60 days" } };
    const doc = applyEvent(pilot, { type: "document", id: "csa", values: { provider: "Acme" } }, registry);
    expect(doc?.id).toBe("csa");
    expect(doc?.values).not.toHaveProperty("pilot_period");
  });

  it("fields events update the current document", () => {
    const doc = applyEvent({ id: "csa", values: { provider: "Acme" } }, { type: "fields", updates: { customer: "Beta" } }, registry);
    expect(doc).toEqual({ id: "csa", values: { provider: "Acme", customer: "Beta" } });
  });

  it("ignores fields with no document, unknown documents and other events", () => {
    expect(applyEvent(null, { type: "fields", updates: { customer: "Beta" } }, registry)).toBeNull();
    const csa: DocState = { id: "csa", values: {} };
    expect(applyEvent(csa, { type: "document", id: "nope", values: {} }, registry)).toBe(csa);
    expect(applyEvent(csa, { type: "done" }, registry)).toBe(csa);
  });
});
