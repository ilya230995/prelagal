import type { Block, Segment } from "./blocks";

const PAGE = { w: 612, h: 792, margin: 64 }; // US Letter, points
const CONTENT_W = PAGE.w - PAGE.margin * 2;

type Word = { text: string; bold: boolean; spaceBefore: boolean };

/** Splits segments into words, remembering whether real whitespace preceded each one
 *  (so “**bold**” directly after a quote mark stays glued to it). */
function toWords(segments: Segment[]): Word[] {
  const words: Word[] = [];
  let pendingSpace = false;
  for (const seg of segments) {
    for (const tok of seg.text.split(/(\s+)/).filter(Boolean)) {
      if (/^\s+$/.test(tok)) {
        pendingSpace = true;
      } else {
        words.push({ text: tok, bold: !!seg.bold, spaceBefore: pendingSpace });
        pendingSpace = false;
      }
    }
  }
  return words;
}

/** Generates the document's PDF and triggers a browser download. jsPDF is imported lazily (client only). */
export async function downloadPdf(blocks: Block[], filename: string) {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  let y = PAGE.margin;

  const ensure = (height: number) => {
    if (y + height > PAGE.h - PAGE.margin) {
      doc.addPage();
      y = PAGE.margin;
    }
  };

  const setFont = (bold: boolean, size: number) => {
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(size);
  };

  /** Breaks a single over-long token (URL, unspaced string) into chunks that fit `width`. */
  const breakToken = (text: string, width: number): string[] => {
    if (doc.getTextWidth(text) <= width) return [text];
    const chunks: string[] = [];
    let current = "";
    for (const ch of text) {
      if (current && doc.getTextWidth(current + ch) > width) {
        chunks.push(current);
        current = "";
      }
      current += ch;
    }
    if (current) chunks.push(current);
    return chunks;
  };

  /** Word-wrapped paragraph with inline bold, starting at x; advances y. */
  const writeRich = (segments: Segment[], x: number, width: number, size = 10.5) => {
    const lineH = size * 1.45;
    let cx = x;
    ensure(lineH);
    const newLine = () => {
      y += lineH;
      cx = x;
      ensure(lineH);
    };
    for (const word of toWords(segments)) {
      setFont(word.bold, size);
      const chunks = breakToken(word.text, width);
      chunks.forEach((chunk, i) => {
        const w = doc.getTextWidth(chunk);
        const gap = i === 0 && word.spaceBefore && cx > x ? doc.getTextWidth(" ") : 0;
        if (cx > x && (i > 0 || cx + gap + w > x + width)) newLine();
        else cx += gap;
        doc.text(chunk, cx, y + size);
        cx += w;
      });
    }
    y += lineH;
  };

  for (const block of blocks) {
    switch (block.type) {
      case "title":
        setFont(true, 20);
        doc.text(block.text, PAGE.margin, y + 20);
        y += 40;
        break;
      case "heading":
        ensure(40);
        y += 8;
        setFont(true, 13);
        doc.text(block.text, PAGE.margin, y + 13);
        y += 26;
        break;
      case "paragraph":
        writeRich(block.segments, PAGE.margin, CONTENT_W);
        y += 8;
        break;
      case "labeled":
        ensure(40);
        setFont(true, 11.5);
        doc.text(block.label, PAGE.margin, y + 11.5);
        y += 20;
        for (const line of block.lines) writeRich([{ text: line }], PAGE.margin, CONTENT_W);
        y += 8;
        break;
      case "clause": {
        const x0 = PAGE.margin + (block.depth ?? 0) * 22; // nested clauses step right
        const label = 34; // room for "10.13" / "(iii)"
        ensure(20);
        setFont(false, 10.5);
        doc.text(block.number, x0, y + 10.5);
        writeRich(block.segments, x0 + label, CONTENT_W - (x0 - PAGE.margin) - label);
        y += 6;
        break;
      }
      case "signatures": {
        const colW = [110, (CONTENT_W - 110) / 2, (CONTENT_W - 110) / 2];
        const pad = 5;
        const fontSize = 9.5;
        const lineH = 12;
        // Wrap every cell first so each row is as tall as its tallest cell (nothing is cut off).
        const wrap = (cells: string[], bold: boolean) =>
          cells.map((cell, i) => {
            setFont(bold || i === 0, fontSize);
            return cell
              .split("\n")
              .flatMap((l) => doc.splitTextToSize(l, colW[i] - pad * 2) as string[]);
          });
        const rows = [block.header, ...block.rows].map((cells, r) => {
          const lines = wrap(cells, r === 0);
          const height = Math.max(30, Math.max(...lines.map((l) => l.length)) * lineH + pad * 2);
          return { lines, height };
        });
        ensure(rows[0].height + rows[1].height); // never strand the header alone
        rows.forEach(({ lines, height }, r) => {
          if (r > 0) ensure(height); // a long table may continue on the next page
          let x = PAGE.margin;
          lines.forEach((cellLines, i) => {
            doc.rect(x, y, colW[i], height);
            setFont(r === 0 || i === 0, fontSize);
            doc.text(cellLines, x + pad, y + pad + fontSize);
            x += colW[i];
          });
          y += height;
        });
        y += 16;
        break;
      }
      case "footnote":
        ensure(20);
        setFont(false, 9);
        doc.setTextColor(110);
        for (const line of doc.splitTextToSize(block.text, CONTENT_W) as string[]) {
          ensure(13);
          doc.text(line, PAGE.margin, y + 9);
          y += 13;
        }
        doc.setTextColor(0);
        break;
    }
  }

  doc.save(filename);
}
