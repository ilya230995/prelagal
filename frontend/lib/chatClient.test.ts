import { afterEach, describe, expect, it, vi } from "vitest";
import { buildChatRequest, type ChatEvent } from "./chat";
import { streamChat } from "./chatClient";
import { defaultValues } from "./nda";

const request = buildChatRequest([{ id: "1", role: "user", content: "hi" }], defaultValues(), "2026-11-16");

/** A streaming Response whose body arrives in the given byte chunks. */
function streamResponse(chunks: Uint8Array[], init?: ResponseInit) {
  return new Response(
    new ReadableStream({
      start(c) {
        chunks.forEach((ch) => c.enqueue(ch));
        c.close();
      },
    }),
    init,
  );
}

/** Split UTF-8 bytes at fixed size, so lines and multi-byte characters break mid-chunk. */
function bytesIn(text: string, size: number) {
  const bytes = new TextEncoder().encode(text);
  const out: Uint8Array[] = [];
  for (let i = 0; i < bytes.length; i += size) out.push(bytes.slice(i, i + size));
  return out;
}

async function collect(gen: AsyncGenerator<ChatEvent>) {
  const out: ChatEvent[] = [];
  for await (const e of gen) out.push(e);
  return out;
}

const mockFetch = (impl: () => Promise<Response>) => vi.stubGlobal("fetch", vi.fn(impl));

afterEach(() => vi.unstubAllGlobals());

describe("streamChat", () => {
  it("posts the request and yields events across awkward chunk boundaries", async () => {
    const body =
      '{"type":"delta","text":"Héllo 😀"}\n{"type":"delta","text":" there"}\n' +
      '{"type":"fields","updates":{"termYears":2}}\n{"type":"done"}\n';
    mockFetch(async () => streamResponse(bytesIn(body, 3)));

    const events = await collect(streamChat(request));

    expect(events).toEqual([
      { type: "delta", text: "Héllo 😀" },
      { type: "delta", text: " there" },
      { type: "fields", updates: { termYears: 2 } },
      { type: "done" },
    ]);
    const [url, init] = vi.mocked(fetch).mock.calls[0];
    expect(url).toBe("/api/chat");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(init?.body as string)).toEqual(request);
  });

  it("handles a final line without a trailing newline", async () => {
    mockFetch(async () => streamResponse(bytesIn('{"type":"done"}', 100)));
    expect(await collect(streamChat(request))).toEqual([{ type: "done" }]);
  });

  it("stops at a server error event", async () => {
    mockFetch(async () => streamResponse(bytesIn('{"type":"error","message":"busy"}\n{"type":"done"}\n', 8)));
    expect(await collect(streamChat(request))).toEqual([{ type: "error", message: "busy" }]);
  });

  it("reports a stream that ends without done", async () => {
    mockFetch(async () => streamResponse(bytesIn('{"type":"delta","text":"Hal', 4)));
    const events = await collect(streamChat(request));
    expect(events.at(-1)).toMatchObject({ type: "error", message: expect.stringMatching(/connection was lost/) });
  });

  it("reports HTTP errors and network failures as error events", async () => {
    mockFetch(async () => new Response("nope", { status: 422 }));
    expect((await collect(streamChat(request)))[0].type).toBe("error");

    mockFetch(async () => {
      throw new TypeError("Failed to fetch");
    });
    expect(await collect(streamChat(request))).toEqual([
      { type: "error", message: "Couldn’t reach the server. Please try again." },
    ]);
  });

  it("rethrows when aborted by the caller", async () => {
    const ctrl = new AbortController();
    mockFetch(async () => {
      ctrl.abort();
      throw new DOMException("aborted", "AbortError");
    });
    await expect(collect(streamChat(request, ctrl.signal))).rejects.toThrow("aborted");
  });
});
