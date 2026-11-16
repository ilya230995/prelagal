"use client";

import { useEffect, useRef, useState } from "react";
import { MAX_MESSAGE_CHARS, type ChatMsg } from "@/lib/chat";

function TypingDots() {
  return (
    <span className="inline-flex gap-1 py-1">
      <span className="sr-only">Assistant is typing…</span>
      {[0, 150, 300].map((delay) => (
        <span
          key={delay}
          aria-hidden="true"
          className="size-2 animate-bounce rounded-full bg-brand-yellow"
          style={{ animationDelay: `${delay}ms` }}
        />
      ))}
    </span>
  );
}

function Bubble({ msg, typing }: { msg: ChatMsg; typing: boolean }) {
  const mine = msg.role === "user";
  return (
    <li className={`flex ${mine ? "justify-end" : "justify-start"}`}>
      <div
        className={`max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-4 py-2 text-sm ${
          mine
            ? "rounded-br-sm bg-brand-blue/15 text-brand-navy"
            : "rounded-bl-sm border border-zinc-200 bg-white text-zinc-900"
        }`}
      >
        <span className="sr-only">{mine ? "You: " : "Assistant: "}</span>
        {typing ? <TypingDots /> : msg.content}
        {msg.question && (
          <p className={`rounded-md border-l-4 border-brand-yellow bg-brand-yellow/10 px-3 py-1.5 font-semibold text-brand-navy ${msg.content ? "mt-2" : ""}`}>
            <span className="sr-only">Next question: </span>
            {msg.question}
          </p>
        )}
      </div>
    </li>
  );
}

export function ChatPanel({
  messages,
  streaming,
  error,
  onSend,
}: {
  messages: ChatMsg[];
  streaming: boolean;
  error: string | null;
  onSend: (text: string) => Promise<boolean>;
}) {
  const [input, setInput] = useState("");
  const logRef = useRef<HTMLDivElement>(null);

  // Keep the newest message in view as replies stream in.
  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, error]);

  const submit = async () => {
    const text = input;
    if (!text.trim() || streaming) return;
    setInput("");
    if (!(await onSend(text))) setInput(text); // failed before any reply: let the user retry
  };

  const last = messages.at(-1);
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-zinc-200 bg-zinc-50">
      <div ref={logRef} role="log" aria-label="Conversation" className="min-h-0 flex-1 overflow-y-auto p-4">
        <ul className="space-y-3">
          {messages.map((m) => (
            <Bubble key={m.id} msg={m} typing={streaming && m === last && m.role === "assistant" && !m.content && !m.question} />
          ))}
        </ul>
      </div>

      {error && (
        <p role="alert" className="border-t border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">
          {error}
        </p>
      )}

      <form
        className="flex items-end gap-2 border-t border-zinc-200 bg-white p-3"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <textarea
          aria-label="Message"
          rows={2}
          maxLength={MAX_MESSAGE_CHARS}
          placeholder="Type your answer… (Shift+Enter for a new line)"
          className="min-h-0 flex-1 resize-none rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-900 placeholder:text-brand-gray focus:border-brand-blue focus:outline-none focus:ring-1 focus:ring-brand-blue"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <button
          type="submit"
          disabled={streaming || !input.trim()}
          className="rounded-md bg-brand-purple px-4 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50"
        >
          Send
        </button>
      </form>
    </div>
  );
}
