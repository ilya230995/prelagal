// Inline template markup -> plain-text segments.
//
// The standard terms keep their defined terms ("Customer", "General Cap Amount"): in Common Paper
// agreements those Variables take their meaning from the Cover Page, where the values are shown.
// So every <span> is unwrapped to its text; links become their text; **bold** toggles bold.

import type { Segment } from "../../blocks";

const HEADER = /^<span class="header_[23]"[^>]*>([\s\S]*?)<\/span>\s*/;

/** Split a leading section-title span (header_2 / header_3) from the rest of an item's text. */
export function splitHeader(text: string): { title: string | null; rest: string } {
  const m = text.match(HEADER);
  return m ? { title: plainText(m[1]), rest: text.slice(m[0].length) } : { title: null, rest: text };
}

function stripMarkup(text: string): string {
  return text
    .replace(/<\/?span[^>]*>/g, "") // placeholder, header and anchor spans: keep their content
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1") // [text](url) -> text
    .replace(/<(https?:\/\/[^>\s]+)>/g, "$1"); // <https://...> -> https://...
}

export function plainText(text: string): string {
  return stripMarkup(text).replace(/\*\*/g, "").replace(/\s+/g, " ").trim();
}

export function toSegments(text: string): Segment[] {
  const parts = stripMarkup(text).replace(/\s+/g, " ").trim().split("**");
  return parts
    .map((part, i) => (i % 2 === 1 ? { text: part, bold: true } : { text: part }))
    .filter((s) => s.text !== "");
}
