"use client";

import { useMemo, useState } from "react";
import { useNdaChat } from "@/hooks/useNdaChat";
import { buildDocument } from "@/lib/nda";
import { downloadPdf } from "@/lib/pdf";
import { ChatPanel } from "./ChatPanel";
import { NdaPreview } from "./NdaPreview";

export function NdaCreator({ terms }: { terms: string }) {
  const { messages, values, isStreaming, error, send } = useNdaChat();
  const [busy, setBusy] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);

  const blocks = useMemo(() => buildDocument(terms, values), [terms, values]);

  const download = async () => {
    setBusy(true);
    setPdfError(null);
    try {
      await downloadPdf(blocks);
    } catch (e) {
      console.error(e);
      setPdfError("Couldn’t generate the PDF. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto grid w-full max-w-7xl gap-8 px-4 py-8 lg:grid-cols-[minmax(0,440px)_minmax(0,1fr)]">
      <section
        aria-label="AI assistant"
        className="flex h-[70vh] flex-col gap-4 lg:sticky lg:top-4 lg:h-[calc(100vh-4rem)]"
      >
        <header className="border-l-4 border-brand-yellow pl-3">
          <h1 className="text-xl font-bold text-brand-navy">Mutual NDA assistant</h1>
          <p className="text-sm text-brand-gray">Chat with the AI; the agreement fills in as you go.</p>
        </header>

        <ChatPanel messages={messages} streaming={isStreaming} error={error} onSend={send} />

        {pdfError && <p role="alert" className="text-sm text-red-700">{pdfError}</p>}
        <button
          type="button"
          onClick={download}
          disabled={busy}
          className="w-full rounded-md bg-brand-purple px-4 py-2.5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60"
        >
          {busy ? "Generating…" : "Download PDF"}
        </button>
      </section>

      <section aria-label="Document preview" className="min-w-0">
        <div className="rounded-lg border border-zinc-200 bg-white p-8 shadow-sm lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto">
          <NdaPreview blocks={blocks} />
        </div>
      </section>
    </div>
  );
}
