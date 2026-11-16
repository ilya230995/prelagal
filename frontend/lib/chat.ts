// Pure logic for the AI chat: message types, the NDJSON wire protocol and request building.
// No React or network code here.

export type ChatRole = "user" | "assistant";
/** `content` is the reply; an assistant message may end with a highlighted follow-up `question`. */
export type ChatMsg = { id: string; role: ChatRole; content: string; question?: string };

/** One line of the /api/chat NDJSON stream (see backend/app/chat.py). */
export type ChatEvent =
  | { type: "delta"; text: string }
  | { type: "document"; id: string; values: unknown }
  | { type: "fields"; updates: unknown }
  | { type: "question"; text: string }
  | { type: "done" }
  | { type: "error"; message: string };

export type ChatRequest = {
  document: string | null; // null until a document has been chosen
  messages: { role: ChatRole; content: string }[];
  values: unknown;
  today: string;
};

// Limits mirrored from the backend so requests aren't rejected.
export const MAX_MESSAGES = 40;
export const MAX_MESSAGE_CHARS = 4000;

/** The opening assistant message, listing what can be drafted. */
export function buildGreeting(documentNames: string[]): ChatMsg {
  return {
    id: "greeting",
    role: "assistant",
    content: `Hi! I can help you draft a legal agreement. I can prepare: ${documentNames.join(", ")}.`,
    question: "Which one do you need? Or describe what you're trying to do and I'll suggest the right one.",
  };
}

const isEvent = (x: unknown): x is ChatEvent => {
  if (typeof x !== "object" || x === null) return false;
  const e = x as Record<string, unknown>;
  switch (e.type) {
    case "delta":
    case "question":
      return typeof e.text === "string";
    case "document":
      return typeof e.id === "string";
    case "error":
      return typeof e.message === "string";
    case "fields":
    case "done":
      return true;
    default:
      return false;
  }
};

/** Split buffered NDJSON into complete events; the trailing partial line is returned as `rest`.
 *  Blank or malformed lines are skipped rather than failing the whole stream. */
export function parseNdjsonLines(buffer: string): { events: ChatEvent[]; rest: string } {
  const lines = buffer.split("\n");
  const rest = lines.pop() ?? "";
  const events: ChatEvent[] = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    try {
      const parsed: unknown = JSON.parse(line);
      if (isEvent(parsed)) events.push(parsed);
    } catch {
      // skip malformed line
    }
  }
  return { events, rest };
}

/** Apply a streamed `delta` or `question` event to the assistant message being written. */
export function applyReplyEvent(msg: ChatMsg, event: ChatEvent): ChatMsg {
  if (event.type === "delta") return { ...msg, content: msg.content + event.text };
  if (event.type === "question") return { ...msg, question: event.text };
  return msg;
}

/** A message as the LLM sees it in the history: the reply, then its question after a blank line.
 *  Over the size limit the reply is trimmed, so the question (what the user answered) survives. */
export function toWireContent(m: ChatMsg): string {
  if (!m.question) return m.content.slice(0, MAX_MESSAGE_CHARS);
  const question = m.question.slice(0, MAX_MESSAGE_CHARS);
  const room = MAX_MESSAGE_CHARS - question.length - 2;
  const reply = m.content.trim().slice(0, Math.max(room, 0));
  return reply ? `${reply}\n\n${question}` : question;
}

/** The request body for one turn: non-empty messages (most recent MAX_MESSAGES), ending with the user's. */
export function buildChatRequest(
  messages: ChatMsg[],
  document: string | null,
  values: unknown,
  today: string,
): ChatRequest {
  return {
    document,
    messages: messages
      .map((m) => ({ role: m.role, content: toWireContent(m) }))
      .filter((m) => m.content.trim())
      .slice(-MAX_MESSAGES),
    values: document ? values : {},
    today,
  };
}
