import { describe, expect, it } from "vitest";
import { buildChatRequest, buildGreeting, MAX_MESSAGES, parseNdjsonLines, type ChatMsg } from "./chat";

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

  it("parses document events", () => {
    const { events } = parseNdjsonLines('{"type":"document","id":"csa","values":{"provider":"Acme"}}\n');
    expect(events).toEqual([{ type: "document", id: "csa", values: { provider: "Acme" } }]);
  });

  it("skips blank, malformed and unknown lines", () => {
    const { events } = parseNdjsonLines(
      '\n  \nnot json\n{"type":"mystery"}\n{"type":"delta","text":5}\n{"type":"document","id":3}\n[1]\n{"type":"error","message":"m"}\n',
    );
    expect(events).toEqual([{ type: "error", message: "m" }]);
  });
});

describe("buildGreeting", () => {
  it("lists every document", () => {
    const g = buildGreeting(["Cloud Service Agreement", "Pilot Agreement"]);
    expect(g).toMatchObject({ id: "greeting", role: "assistant" });
    expect(g.content).toContain("Cloud Service Agreement, Pilot Agreement");
  });
});

describe("buildChatRequest", () => {
  const msg = (id: string, role: ChatMsg["role"], content: string): ChatMsg => ({ id, role, content });
  const greeting = buildGreeting(["Pilot Agreement"]);

  it("sends role/content of non-empty messages with the document, values and date", () => {
    const values = { provider: "Acme" };
    const req = buildChatRequest(
      [greeting, msg("1", "user", "A pilot"), msg("2", "assistant", ""), msg("3", "user", "60 days")],
      "pilot-agreement",
      values,
      "2026-11-16",
    );
    expect(req).toEqual({
      document: "pilot-agreement",
      messages: [
        { role: "assistant", content: greeting.content },
        { role: "user", content: "A pilot" },
        { role: "user", content: "60 days" },
      ],
      values,
      today: "2026-11-16",
    });
  });

  it("sends no document and empty values before one is chosen", () => {
    const req = buildChatRequest([msg("1", "user", "hi")], null, { stale: true }, "2026-11-16");
    expect(req.document).toBeNull();
    expect(req.values).toEqual({});
  });

  it("keeps only the most recent messages within the backend limit", () => {
    const many = Array.from({ length: 50 }, (_, i) => msg(String(i), i % 2 ? "assistant" : "user", `m${i}`));
    many.push(msg("last", "user", "final"));
    const req = buildChatRequest(many, null, {}, "2026-11-16");
    expect(req.messages).toHaveLength(MAX_MESSAGES);
    expect(req.messages.at(-1)).toEqual({ role: "user", content: "final" });
  });
});
