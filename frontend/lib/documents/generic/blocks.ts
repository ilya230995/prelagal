// Parsed template items -> the "Standard Terms" blocks.
//
// Numbering follows the template's own scheme so its cross-references ("Section 5.3",
// "Section 2.1(a)") stay correct: top-level items are section headings "N. Title", the next level
// is "N.M", and deeper levels are "(a)" / "(i)" using the source markers.

import type { Block } from "../../blocks";
import { plainText, splitHeader, toSegments } from "./inline";
import type { TemplateItem } from "./template";

export function buildTermsBlocks(items: TemplateItem[]): Block[] {
  const blocks: Block[] = [];
  let section = "";
  for (const item of items) {
    const { title, rest } = splitHeader(item.text);
    if (item.depth === 0) {
      section = item.marker;
      blocks.push({ type: "heading", text: `${section}. ${title ?? plainText(rest)}` });
      if (title && rest.trim()) blocks.push({ type: "clause", number: "", segments: toSegments(rest), depth: 0 });
      continue;
    }
    const number = item.depth === 1 ? `${section}.${item.marker}` : `(${item.marker})`;
    const segments = toSegments(rest);
    if (title) segments.unshift({ text: `${title} `, bold: true });
    blocks.push({ type: "clause", number, segments, depth: item.depth - 1 });
  }
  return blocks;
}
