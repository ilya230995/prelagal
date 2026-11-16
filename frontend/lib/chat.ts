// Pure logic for the AI chat: message types, the NDJSON wire protocol, and merging the
// assistant's field updates into the NDA values. No React or network code here.

import type { NdaValues, Party } from "./nda";

export type ChatRole = "user" | "assistant";
export type ChatMsg = { id: string; role: ChatRole; content: string };

/** One line of the /api/chat NDJSON stream (see backend/app/chat.py). */
export type ChatEvent =
  | { type: "delta"; text: string }
  | { type: "fields"; updates: unknown }
  | { type: "done" }
  | { type: "error"; message: string };

export type ChatRequest = {
  document: string;
  messages: { role: ChatRole; content: string }[];
  values: NdaValues;
  today: string;
};

// Limits mirrored from the backend so requests aren't rejected.
export const MAX_MESSAGES = 40;
export const MAX_MESSAGE_CHARS = 4000;

/** The backend document registry id (backend/app/documents). */
export const DOCUMENT_ID = "mutual-nda";

export const GREETING: ChatMsg = {
  id: "greeting",
  role: "assistant",
  content:
    "Hi! I'll help you draft a Mutual Non-Disclosure Agreement. To start, who are the two parties, and what's the purpose of sharing confidential information?",
};

const isEvent = (x: unknown): x is ChatEvent => {
  if (typeof x !== "object" || x === null) return false;
  const e = x as Record<string, unknown>;
  switch (e.type) {
    case "delta":
      return typeof e.text === "string";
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
export function buildChatRequest(messages: ChatMsg[], values: NdaValues, today: string): ChatRequest {
  return {
    document: DOCUMENT_ID,
    messages: messages
      .filter((m) => m.content.trim())
      .slice(-MAX_MESSAGES)
      .map(({ role, content }) => ({ role, content: content.slice(0, MAX_MESSAGE_CHARS) })),
    values,
    today,
  };
}

// --- applying the assistant's updates --------------------------------------------------------

/** Field changes from a `fields` event. The backend validates every value (types, enums, year
 *  range, real dates, no blanks) and sends only valid keys, so the client just merges them. */
export type NdaPatch = Partial<Omit<NdaValues, "party1" | "party2">> & {
  party1?: Partial<Party>;
  party2?: Partial<Party>;
};

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

/** Merge a validated patch into the values; parties are merged field by field. */
export function applyPatch(v: NdaValues, patch: unknown): NdaValues {
  if (!isRecord(patch)) return v;
  const { party1, party2, ...fields } = patch as NdaPatch;
  return {
    ...v,
    ...fields,
    party1: isRecord(party1) ? { ...v.party1, ...party1 } : v.party1,
    party2: isRecord(party2) ? { ...v.party2, ...party2 } : v.party2,
  };
}
