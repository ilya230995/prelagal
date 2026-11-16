"use client";

import { useMemo, useState } from "react";
import { useDocumentChat } from "@/hooks/useDocumentChat";
import { buildGreeting } from "@/lib/chat";
import { buildRegistry } from "@/lib/documents/registry";
import type { DocumentSources } from "@/lib/documents/types";
import { downloadPdf } from "@/lib/pdf";
import { ChatPanel } from "./ChatPanel";
import { DocumentPreview } from "./DocumentPreview";

export function DocumentCreator({ sources }: { sources: DocumentSources }) {
  const registry = useMemo(() => buildRegistry(sources), [sources]);
  const greeting = useMemo(() => buildGreeting(sources.manifest.documents.map((d) => d.name)), [sources]);
  const { messages, doc, isStreaming, error, send } = useDocumentChat(registry, greeting);
  const [busy, setBusy] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);

  const docModule = doc ? registry.get(doc.id) : undefined;
  const blocks = useMemo(() => (doc && docModule ? docModule.buildBlocks(doc.values) : null), [doc, docModule]);

  const download = async () => {
    if (!blocks || !docModule) return;
    setBusy(true);
    setPdfError(null);
    try {
      await downloadPdf(blocks, docModule.pdfFilename);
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
          <h1 className="text-xl font-bold text-brand-navy">{docModule?.name ?? "Legal document assistant"}</h1>
          <p className="text-sm text-brand-gray">
            {docModule ? "Chat with the AI; the agreement fills in as you go." : "Tell the AI what you need to get started."}
          </p>
        </header>

        <ChatPanel messages={messages} streaming={isStreaming} error={error} onSend={send} />

        {pdfError && <p role="alert" className="text-sm text-red-700">{pdfError}</p>}
        {!blocks && (
          <p id="pdf-hint" className="text-xs text-zinc-600">
            Download becomes available once a document is chosen.
          </p>
        )}
        <button
          type="button"
          onClick={download}
          disabled={busy || !blocks}
          aria-describedby={blocks ? undefined : "pdf-hint"}
          className="w-full rounded-md bg-brand-purple px-4 py-2.5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60"
        >
          {busy ? "Generating…" : "Download PDF"}
        </button>
      </section>

      <section aria-label="Document preview" className="min-w-0">
        <div className="rounded-lg border border-zinc-200 bg-white p-8 shadow-sm lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto">
          {blocks ? (
            <DocumentPreview blocks={blocks} />
          ) : (
            <div className="space-y-3 text-sm text-zinc-700">
              <h2 className="text-lg font-semibold text-brand-navy">Your document will appear here</h2>
              <p>Once you and the assistant pick a document, its preview fills in as you answer. Available documents:</p>
              <ul className="list-disc space-y-1 pl-5">
                {sources.manifest.documents.map((d) => (
                  <li key={d.id}>
                    <span className="font-medium text-zinc-900">{d.name}</span>
                    <span className="text-brand-gray"> — {d.useWhen}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
