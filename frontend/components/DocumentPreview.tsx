import type { Block, Segment } from "@/lib/blocks";

function Rich({ segments }: { segments: Segment[] }) {
  return (
    <>
      {segments.map((s, i) => (
        <span key={i} className={s.bold ? "font-semibold" : undefined}>
          {s.text}
        </span>
      ))}
    </>
  );
}

// The page owns the <h1>, so the document title starts at <h2>.
export function DocumentPreview({ blocks }: { blocks: Block[] }) {
  return (
    <article className="space-y-3 text-[13px] leading-relaxed text-zinc-900">
      {blocks.map((b, i) => {
        switch (b.type) {
          case "title":
            return <h2 key={i} className="text-2xl font-bold">{b.text}</h2>;
          case "heading":
            return <h3 key={i} className="pt-3 text-base font-bold">{b.text}</h3>;
          case "paragraph":
            return <p key={i}><Rich segments={b.segments} /></p>;
          case "labeled":
            return (
              <div key={i}>
                <h4 className="font-semibold">{b.label}</h4>
                {b.lines.map((line, j) => <p key={j}>{line}</p>)}
              </div>
            );
          case "clause":
            return (
              <p key={i} className="flex gap-2" style={b.depth ? { marginLeft: `${b.depth * 1.5}rem` } : undefined}>
                <span className="w-9 shrink-0">{b.number}</span>
                <span><Rich segments={b.segments} /></span>
              </p>
            );
          case "signatures":
            return (
              <table key={i} className="w-full table-fixed border-collapse text-xs">
                <thead>
                  <tr>
                    {b.header.map((h, j) => (
                      <th key={j} scope="col" className="border border-zinc-400 p-2">
                        {h || <span className="sr-only">Field</span>}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {b.rows.map(([label, ...cells]) => (
                    <tr key={label}>
                      <th scope="row" className="border border-zinc-400 p-2 text-left font-semibold">{label}</th>
                      {cells.map((c, j) => (
                        <td key={j} className="h-8 whitespace-pre-line break-words border border-zinc-400 p-2">{c}</td>
                      ))}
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
