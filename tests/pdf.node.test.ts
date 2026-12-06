// Runs in Node (typed by tsconfig.api.json): builds the sample PDF, checks the committed copy
// matches, and reads it back with pdf.js the same way the browser does.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { buildSamplePdf } from '../scripts/samplePdf.js';
import { itemsToText, type PdfTextItem } from '../shared/pdfLayout.js';
import { quoteAppearsIn } from '../shared/grounding.js';
import { SAMPLE_MEMO_TEXT, looksLikeSampleMemo } from '../src/data/sampleMemo.js';
import { SAMPLE_EXTRACTION } from '../src/data/sampleExtraction.js';

const FILE = fileURLToPath(new URL('../public/sample-offering-memo.pdf', import.meta.url));
const SAMPLE_PDF_FOOTER = 'Fictional sample document for a software prototype. Not a real offering.';

async function pdfText(bytes: Uint8Array): Promise<{ text: string; pages: number }> {
  const doc = await getDocument({ data: bytes.slice(), verbosity: 0, useSystemFonts: false }).promise;
  const pages: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    pages.push(itemsToText(content.items as PdfTextItem[]));
  }
  await doc.destroy();
  return { text: pages.join('\n\n'), pages: pages.length };
}

describe('sample PDF', () => {
  const built = buildSamplePdf(SAMPLE_MEMO_TEXT, SAMPLE_PDF_FOOTER);

  it('the committed file matches the sample text', () => {
    if (process.env.WRITE_SAMPLE_PDF) writeFileSync(FILE, built);
    expect(Buffer.compare(readFileSync(FILE), Buffer.from(built))).toBe(0);
  });

  it('reads back as the sample memo, with every extraction quote present', async () => {
    const { text, pages } = await pdfText(built);
    expect(pages).toBeGreaterThanOrEqual(2);
    expect(looksLikeSampleMemo(text)).toBe(true);
    expect(text).toContain('Bellwick Café LLC');
    for (const [k, f] of Object.entries(SAMPLE_EXTRACTION.fields)) expect(quoteAppearsIn(f.quote, text), k).toBe(true);
    for (const r of SAMPLE_EXTRACTION.rentRoll) expect(quoteAppearsIn(r.quote, text), r.suite).toBe(true);
  });
});
