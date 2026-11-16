import { NdaCreator } from "@/components/NdaCreator";
import { getMutualNdaTerms } from "@/lib/template";

export default async function Home() {
  const terms = await getMutualNdaTerms();
  return (
    <main className="flex-1 bg-zinc-50">
      <NdaCreator terms={terms} />
    </main>
  );
}
