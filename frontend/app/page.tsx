import { DocumentCreator } from "@/components/DocumentCreator";
import { loadDocumentSources } from "@/lib/template";

export default async function Home() {
  const sources = await loadDocumentSources();
  return (
    <main className="flex-1 bg-zinc-50">
      <DocumentCreator sources={sources} />
    </main>
  );
}
