import type { Block, Segment } from "@/lib/nda";

function Rich({ segments }: { segments: Segment[] }) {
  return (
    <>
      {segments.map((s, i) => (
        <span key={i} className={`whitespace-pre-line ${s.bold ? "font-semibold" : ""}`}>
          {s.text}
        </span>
      ))}
    </>
  );
}

export function NdaPreview({ blocks }: { blocks: Block[] }) {
  return (
    <article className="space-y-3 text-[13px] leading-relaxed text-zinc-900">
      {blocks.map((b, i) => {
        switch (b.type) {
          case "title":
            return <h1 key={i} className="text-2xl font-bold">{b.text}</h1>;
          case "heading":
            return <h2 key={i} className="pt-3 text-base font-bold">{b.text}</h2>;
          case "paragraph":
            return <p key={i}><Rich segments={b.segments} /></p>;
          case "labeled":
            return (
              <div key={i}>
                <h3 className="font-semibold">{b.label}</h3>
                <p><Rich segments={b.segments} /></p>
              </div>
            );
          case "clause":
            return (
              <p key={i} className="flex gap-2">
                <span className="w-6 shrink-0">{b.number}</span>
                <span><Rich segments={b.segments} /></span>
              </p>
            );
          case "signatures":
            return (
              <table key={i} className="w-full table-fixed border-collapse text-xs">
                <thead>
                  <tr>
                    <th className="border border-zinc-400 p-2" />
                    <th className="border border-zinc-400 p-2">PARTY 1</th>
                    <th className="border border-zinc-400 p-2">PARTY 2</th>
                  </tr>
                </thead>
                <tbody>
                  {(
                    [
                      ["Signature", "", ""],
                      ["Print Name", b.party1.name, b.party2.name],
                      ["Title", b.party1.title, b.party2.title],
                      ["Company", b.party1.company, b.party2.company],
                      ["Notice Address", b.party1.address, b.party2.address],
                      ["Date", "", ""],
                    ] as const
                  ).map(([label, a, c]) => (
                    <tr key={label}>
                      <th className="border border-zinc-400 p-2 text-left font-semibold">{label}</th>
                      <td className="h-8 border border-zinc-400 p-2 break-words">{a}</td>
                      <td className="h-8 border border-zinc-400 p-2 break-words">{c}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            );
          case "footnote":
            return <p key={i} className="pt-2 text-xs text-zinc-500">{b.text}</p>;
        }
      })}
    </article>
  );
}
