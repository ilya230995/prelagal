// Parse a Common Paper standard-terms template into a flat list of numbered items.
//
// Grammar shared by all generic templates: a "# Title" line, then one ordered list indented in
// 4-space levels, each line "<marker>. <text>" where the marker is a number ("1.") at the top two
// levels and a letter or roman numeral ("a.", "iv.") below. Any other non-blank line continues the
// previous item.

export type TemplateItem = { depth: number; marker: string; text: string };
export type ParsedTemplate = { title: string; items: TemplateItem[] };

const ITEM = /^( *)(\d+|[a-z]+)\.\s+(.*)$/;

export function parseTemplate(markdown: string): ParsedTemplate {
  let title = "";
  const items: TemplateItem[] = [];
  for (const line of markdown.split(/\r?\n/)) {
    if (!line.trim()) continue;
    if (!title && line.startsWith("# ")) {
      title = line.slice(2).trim();
      continue;
    }
    const m = line.match(ITEM);
    if (m) {
      items.push({ depth: Math.floor(m[1].length / 4), marker: m[2], text: m[3].trim() });
    } else if (items.length) {
      const last = items[items.length - 1];
      last.text = `${last.text} ${line.trim()}`.trim();
    }
  }
  return { title, items };
}
