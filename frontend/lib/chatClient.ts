// Network client for POST /api/chat: yields NDJSON events as they stream in.

import { parseNdjsonLines, type ChatEvent, type ChatRequest } from "./chat";

// Same origin when FastAPI serves the static export; set NEXT_PUBLIC_API_BASE to point `next dev` at the backend.
const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? "";

const CONNECTION_LOST: ChatEvent = { type: "error", message: "The connection was lost. Please try again." };

/** Stream one chat turn. Always ends with a terminal `done` or `error` event (never throws for HTTP
 *  or stream problems); aborting via `signal` rejects with an AbortError. */
export async function* streamChat(body: ChatRequest, signal?: AbortSignal): AsyncGenerator<ChatEvent> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
  } catch (e) {
    if (signal?.aborted) throw e;
    yield { type: "error", message: "Couldn’t reach the server. Please try again." };
    return;
  }
  if (!res.ok || !res.body) {
    yield { type: "error", message: "The assistant couldn’t handle that request. Please try again." };
    return;
  }

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      const { events, rest } = parseNdjsonLines(done ? `${buffer}\n` : buffer + value);
      buffer = rest;
      for (const event of events) {
        yield event;
        if (event.type === "done" || event.type === "error") return;
      }
      if (done) break;
    }
  } catch (e) {
    if (signal?.aborted) throw e;
  } finally {
    reader.cancel().catch(() => {}); // no-op if fully read; otherwise frees the connection
  }
  yield CONNECTION_LOST; // stream ended without a terminal event
}
