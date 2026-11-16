import type { Block, Party, Segment } from "./nda";

const PAGE = { w: 612, h: 792, margin: 64 }; // US Letter, points
const CONTENT_W = PAGE.w - PAGE.margin * 2;

type Word = { text: string; bold: boolean; spaceBefore: boolean };

/** Splits segments into words, remembering whether real whitespace preceded each one
 *  (so “**bold**” directly after a quote mark stays glued to it). */
function toWords(segments: Segment[]): Word[] {
  const words: Word[] = [];
  let pendingSpace = false;
  for (const seg of segments) {
    for (const tok of seg.text.split(/(\n|[^\S\n]+)/).filter(Boolean)) {
      if (tok === "\n") {
        words.push({ text: "\n", bold: false, spaceBefore: false });
        pendingSpace = false;
      } else if (/^\s+$/.test(tok)) {
        pendingSpace = true;
      } else {
        words.push({ text: tok, bold: !!seg.bold, spaceBefore: pendingSpace });
        pendingSpace = false;
      }
    }
  }
  return words;
}

/** Generates the NDA PDF and triggers a browser download. jsPDF is imported lazily (client only). */
export async function downloadPdf(blocks: Block[], filename = "Mutual-NDA.pdf") {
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

  /** Word-wrapped paragraph with inline bold, starting at x. Returns nothing; advances y. */
  const writeRich = (segments: Segment[], x: number, width: number, size = 10.5) => {
    const lineH = size * 1.45;
    let cx = x;
    ensure(lineH);
    for (const word of toWords(segments)) {
      if (word.text === "\n") {
        y += lineH;
        cx = x;
        ensure(lineH);
        continue;
      }
      setFont(word.bold, size);
      const w = doc.getTextWidth(word.text);
      const gap = word.spaceBefore && cx > x ? doc.getTextWidth(" ") : 0;
      if (cx > x && cx + gap + w > x + width) {
        y += lineH;
        cx = x;
        ensure(lineH);
      } else {
        cx += gap;
      }
      doc.text(word.text, cx, y + size);
      cx += w;
    }
    y += lineH;
  };

  const partyRows = (p1: Party, p2: Party): [string, string, string][] => [
    ["Signature", "", ""],
    ["Print Name", p1.name, p2.name],
    ["Title", p1.title, p2.title],
    ["Company", p1.company, p2.company],
    ["Notice Address", p1.address, p2.address],
    ["Date", "", ""],
  ];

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
        writeRich(block.segments, PAGE.margin, CONTENT_W);
        y += 8;
        break;
      case "clause": {
        const indent = 24;
        ensure(20);
        setFont(false, 10.5);
        doc.text(block.number, PAGE.margin, y + 10.5);
        writeRich(block.segments, PAGE.margin + indent, CONTENT_W - indent);
        y += 6;
        break;
      }
      case "signatures": {
        const rows = partyRows(block.party1, block.party2);
        const colW = [110, (CONTENT_W - 110) / 2, (CONTENT_W - 110) / 2];
        const rowH = 30;
        ensure(rowH * (rows.length + 1) + 10);
        const x0 = PAGE.margin;
        const drawRow = (cells: string[], bold: boolean, top: number) => {
          let x = x0;
          cells.forEach((cell, i) => {
            doc.rect(x, top, colW[i], rowH);
            setFont(bold || i === 0, 9.5);
            const lines = doc.splitTextToSize(cell, colW[i] - 10) as string[];
            doc.text(lines.slice(0, 2), x + 5, top + 12);
            x += colW[i];
          });
        };
        drawRow(["", "PARTY 1", "PARTY 2"], true, y);
        y += rowH;
        for (const r of rows) {
          drawRow(r, false, y);
          y += rowH;
        }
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
