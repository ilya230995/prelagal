// Pure logic for the AI chat: message types, the NDJSON wire protocol and request building.
// No React or network code here.

export type ChatRole = "user" | "assistant";
export type ChatMsg = { id: string; role: ChatRole; content: string };

/** One line of the /api/chat NDJSON stream (see backend/app/chat.py). */
export type ChatEvent =
  | { type: "delta"; text: string }
  | { type: "document"; id: string; values: unknown }
  | { type: "fields"; updates: unknown }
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
    content: `Hi! I can help you draft a legal agreement. I can prepare: ${documentNames.join(", ")}.\n\nWhich one do you need? Or describe what you're trying to do and I'll suggest the right one.`,
  };
}

const isEvent = (x: unknown): x is ChatEvent => {
  if (typeof x !== "object" || x === null) return false;
  const e = x as Record<string, unknown>;
  switch (e.type) {
    case "delta":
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
      .filter((m) => m.content.trim())
      .slice(-MAX_MESSAGES)
      .map(({ role, content }) => ({ role, content: content.slice(0, MAX_MESSAGE_CHARS) })),
    values: document ? values : {},
    today,
  };
}
