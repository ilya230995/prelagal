"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { applyPatch, buildChatRequest, GREETING, type ChatMsg } from "@/lib/chat";
import { streamChat } from "@/lib/chatClient";
import { defaultValues, todayIso, type NdaValues } from "@/lib/nda";

let nextId = 0;
const newId = () => `m${++nextId}`;

/** Conversation + NDA values driven by the AI chat. State lives in memory only. */
export function useNdaChat() {
  const [messages, setMessages] = useState<ChatMsg[]>([GREETING]);
  const [values, setValues] = useState<NdaValues>(() => defaultValues());
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Latest state for building requests inside the async send loop.
  const messagesRef = useRef(messages);
  const valuesRef = useRef(values);
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => {
    messagesRef.current = messages;
    valuesRef.current = values;
  }, [messages, values]);

  // Default the effective date to today; done after mount so the server-rendered shell stays static.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time client-only initialisation
    setValues((p) => (p.effectiveDate ? p : { ...p, effectiveDate: todayIso() }));
  }, []);

  // Abort an in-flight request when the component unmounts.
  useEffect(() => () => abortRef.current?.abort(), []);

  /** Send a user message and stream the reply. Resolves false if the turn failed before any reply
   *  arrived (the message is then removed so the caller can restore it to the input). */
  const send = useCallback(async (input: string): Promise<boolean> => {
    const content = input.trim();
    if (!content || abortRef.current) return false;

    const userMsg: ChatMsg = { id: newId(), role: "user", content };
    const replyId = newId();
    const history = [...messagesRef.current, userMsg];
    const request = buildChatRequest(history, valuesRef.current, todayIso());
    setMessages([...history, { id: replyId, role: "assistant", content: "" }]);
    setIsStreaming(true);
    setError(null);

    const ctrl = new AbortController();
    abortRef.current = ctrl;
    let gotReply = false;
    try {
      for await (const event of streamChat(request, ctrl.signal)) {
        if (event.type === "delta") {
          gotReply = true;
          setMessages((ms) => ms.map((m) => (m.id === replyId ? { ...m, content: m.content + event.text } : m)));
        } else if (event.type === "fields") {
          setValues((v) => applyPatch(v, event.updates));
        } else if (event.type === "error") {
          setError(event.message);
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
  }, []);

  return { messages, values, isStreaming, error, send };
}
