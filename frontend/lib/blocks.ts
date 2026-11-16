// The rendered-document model shared by every document type. Both the HTML preview and the PDF
// export render the same blocks, so they never drift.

export type Segment = { text: string; bold?: boolean };

export type Block =
  | { type: "title"; text: string }
  | { type: "heading"; text: string }
  | { type: "paragraph"; segments: Segment[] }
  | { type: "labeled"; label: string; lines: string[] }
  /** depth: nesting below the first numbered level (0 = top-level clause). */
  | { type: "clause"; number: string; segments: Segment[]; depth?: number }
  | { type: "signatures"; header: string[]; rows: string[][] }
  | { type: "footnote"; text: string };

export const BLANK = "__________";

/** Single-line user text: collapse all whitespace (incl. newlines) so it can't alter structure. */
export const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

/** Multi-line user text -> non-empty trimmed lines. */
export const toLines = (s: string) =>
  s
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

/** Multi-line user text as lines, or `fallback` when it has none. */
export const linesOr = (s: string, fallback: string) => {
  const lines = toLines(s);
  return lines.length ? lines : [fallback];
};

/** Today's date as a local yyyy-mm-dd string (client-only). */
export function todayIso(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
