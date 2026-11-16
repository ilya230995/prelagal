"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { todayIso } from "@/lib/blocks";
import { applyReplyEvent, buildChatRequest, type ChatMsg } from "@/lib/chat";
import { streamChat } from "@/lib/chatClient";
import { applyEvent, type DocState } from "@/lib/chatState";
import type { Registry } from "@/lib/documents/registry";

let nextId = 0;
const newId = () => `m${++nextId}`;

/** Conversation, chosen document and its values, all driven by the AI chat. In memory only. */
export function useDocumentChat(registry: Registry, greeting: ChatMsg) {
  const [messages, setMessages] = useState<ChatMsg[]>([greeting]);
  const [doc, setDoc] = useState<DocState>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Latest state for building requests inside the async send loop.
  const messagesRef = useRef(messages);
  const docRef = useRef(doc);
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => {
    messagesRef.current = messages;
    docRef.current = doc;
  }, [messages, doc]);

  // Abort an in-flight request when the component unmounts.
  useEffect(() => () => abortRef.current?.abort(), []);

  /** Send a user message and stream the reply. Resolves false if the turn failed before any reply
   *  arrived (the message is then removed so the caller can restore it to the input). */
  const send = useCallback(
    async (input: string): Promise<boolean> => {
      const content = input.trim();
      if (!content || abortRef.current) return false;

      const userMsg: ChatMsg = { id: newId(), role: "user", content };
      const replyId = newId();
      const history = [...messagesRef.current, userMsg];
      const current = docRef.current;
      const request = buildChatRequest(history, current?.id ?? null, current?.values ?? {}, todayIso());
      setMessages([...history, { id: replyId, role: "assistant", content: "" }]);
      setIsStreaming(true);
      setError(null);

      const ctrl = new AbortController();
      abortRef.current = ctrl;
      let gotReply = false;
      try {
        for await (const event of streamChat(request, ctrl.signal)) {
          if (event.type === "delta" || event.type === "question") {
            gotReply = true;
            setMessages((ms) => ms.map((m) => (m.id === replyId ? applyReplyEvent(m, event) : m)));
          } else if (event.type === "error") {
            setError(event.message);
          } else {
            setDoc((d) => applyEvent(d, event, registry));
          }
        }
      } catch {
        return false; // aborted (unmount); nothing left to update
      } finally {
        if (abortRef.current === ctrl) abortRef.current = null;
        if (!ctrl.signal.aborted) setIsStreaming(false);
      }

      if (!gotReply) {
        setMessages((ms) => ms.filter((m) => m.id !== replyId && m.id !== userMsg.id));
        return false;
      }
      return true;
    },
    [registry],
  );

  return { messages, doc, isStreaming, error, send };
}
