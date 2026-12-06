// Turns pdf.js text items back into lines. Items carry their own end-of-line flag; a change
// in baseline also starts a new line, so table rows and wrapped paragraphs stay readable.

export interface PdfTextItem {
  str: string;
  hasEOL?: boolean;
  transform?: number[];
}

export function itemsToText(items: PdfTextItem[]): string {
  let out = '';
  let lastY: number | null = null;
  for (const it of items) {
    const y = it.transform?.[5];
    if (lastY != null && y != null && Math.abs(y - lastY) > 1 && out && !out.endsWith('\n')) out += '\n';
    out += it.str;
    if (it.hasEOL) out += '\n';
    if (y != null && it.str) lastY = y;
  }
  return out
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
