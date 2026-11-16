import { describe, expect, it } from "vitest";
import { applyPatch, buildChatRequest, GREETING, MAX_MESSAGES, parseNdjsonLines, type ChatMsg } from "./chat";
import { defaultValues } from "./nda";

describe("parseNdjsonLines", () => {
  it("returns complete events and keeps the partial tail", () => {
    const { events, rest } = parseNdjsonLines('{"type":"delta","text":"Hi"}\n{"type":"done"}\n{"type":"del');
    expect(events).toEqual([{ type: "delta", text: "Hi" }, { type: "done" }]);
    expect(rest).toBe('{"type":"del');
  });

  it("reassembles a line split across chunks", () => {
    const first = parseNdjsonLines('{"type":"delta",');
    expect(first.events).toEqual([]);
    const second = parseNdjsonLines(first.rest + '"text":"x"}\n');
    expect(second.events).toEqual([{ type: "delta", text: "x" }]);
    expect(second.rest).toBe("");
  });

  it("skips blank, malformed and unknown lines", () => {
    const { events } = parseNdjsonLines(
      '\n  \nnot json\n{"type":"mystery"}\n{"type":"delta","text":5}\n[1]\n{"type":"error","message":"m"}\n',
    );
    expect(events).toEqual([{ type: "error", message: "m" }]);
  });
});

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

describe("buildChatRequest", () => {
  const msg = (id: string, role: ChatMsg["role"], content: string): ChatMsg => ({ id, role, content });

  it("sends role/content of non-empty messages with values and date", () => {
    const values = defaultValues();
    const req = buildChatRequest(
      [GREETING, msg("1", "user", "Acme and Beta"), msg("2", "assistant", ""), msg("3", "user", "3 years")],
      values,
      "2026-11-16",
    );
    expect(req).toEqual({
      document: "mutual-nda",
      messages: [
        { role: "assistant", content: GREETING.content },
        { role: "user", content: "Acme and Beta" },
        { role: "user", content: "3 years" },
      ],
      values,
      today: "2026-11-16",
    });
  });

  it("keeps only the most recent messages within the backend limit", () => {
    const many = Array.from({ length: 50 }, (_, i) => msg(String(i), i % 2 ? "assistant" : "user", `m${i}`));
    many.push(msg("last", "user", "final"));
    const req = buildChatRequest(many, defaultValues(), "2026-11-16");
    expect(req.messages).toHaveLength(MAX_MESSAGES);
    expect(req.messages.at(-1)).toEqual({ role: "user", content: "final" });
  });
});
