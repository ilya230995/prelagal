import { describe, expect, it } from "vitest";
import {
  applyReplyEvent,
  buildChatRequest,
  buildGreeting,
  MAX_MESSAGE_CHARS,
  MAX_MESSAGES,
  parseNdjsonLines,
  toWireContent,
  type ChatMsg,
} from "./chat";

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

  it("parses question events", () => {
    expect(parseNdjsonLines('{"type":"question","text":"Who is the customer?"}\n{"type":"question"}\n').events).toEqual([
      { type: "question", text: "Who is the customer?" },
    ]);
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
    expect(g.question).toMatch(/^Which one do you need\?/);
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
        { role: "assistant", content: `${greeting.content}\n\n${greeting.question}` },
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

describe("reply events and history", () => {
  const msg: ChatMsg = { id: "r", role: "assistant", content: "" };

  it("applyReplyEvent appends deltas and sets the question", () => {
    const withText = applyReplyEvent(applyReplyEvent(msg, { type: "delta", text: "Got " }), { type: "delta", text: "it." });
    expect(withText.content).toBe("Got it.");
    expect(applyReplyEvent(withText, { type: "question", text: "Who signs?" })).toEqual({ ...withText, question: "Who signs?" });
    expect(applyReplyEvent(withText, { type: "done" })).toBe(withText);
  });

  it("toWireContent joins the reply and question with a blank line", () => {
    expect(toWireContent({ ...msg, content: "Got it.", question: "Who signs?" })).toBe("Got it.\n\nWho signs?");
    expect(toWireContent({ ...msg, content: "", question: "Who signs?" })).toBe("Who signs?");
    expect(toWireContent({ ...msg, content: "Plain" })).toBe("Plain");
  });

  it("toWireContent keeps the question when trimming a long reply", () => {
    const wire = toWireContent({ ...msg, content: "x".repeat(5000), question: "Who signs?" });
    expect(wire).toHaveLength(MAX_MESSAGE_CHARS);
    expect(wire.endsWith("\n\nWho signs?")).toBe(true);
  });

  it("a question-only assistant message is still sent", () => {
    const req = buildChatRequest([{ ...msg, question: "Which one?" }, { id: "u", role: "user", content: "CSA" }], null, {}, "2026-11-16");
    expect(req.messages).toEqual([{ role: "assistant", content: "Which one?" }, { role: "user", content: "CSA" }]);
  });
});
