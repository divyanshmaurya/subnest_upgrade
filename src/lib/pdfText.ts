// Reads the text layer of a PDF in the browser with pdf.js. The library and its worker load
// only when someone picks a PDF, so the first page load stays small. The legacy build is used
// for older Safari on iPhones and iPads.

import { itemsToText, type PdfTextItem } from '../../shared/pdfLayout';

export const MAX_PDF_BYTES = 20 * 1024 * 1024;
export const MAX_PDF_PAGES = 60;

export interface PdfText {
  text: string;
  pages: number;
  pagesRead: number;
}

export class PdfReadError extends Error {}

export async function readPdfText(data: ArrayBuffer): Promise<PdfText> {
  if (data.byteLength > MAX_PDF_BYTES) throw new PdfReadError('That PDF is over 20 MB. Try a smaller file or paste the text.');
  const [pdfjs, worker] = await Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs'),
    import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  let doc;
  try {
    doc = await pdfjs.getDocument({ data: new Uint8Array(data), verbosity: 0 }).promise;
  } catch (e) {
    const name = e instanceof Error ? e.name : '';
    throw new PdfReadError(name === 'PasswordException' ? 'That PDF is password-protected.' : "That file couldn't be read as a PDF.");
  }
  try {
    const pagesRead = Math.min(doc.numPages, MAX_PDF_PAGES);
    const pages: string[] = [];
    for (let p = 1; p <= pagesRead; p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      pages.push(itemsToText(content.items as PdfTextItem[]));
      page.cleanup();
    }
    const text = pages.join('\n\n').trim();
    if (text.replace(/\s/g, '').length < 40) {
      throw new PdfReadError('This PDF has no readable text layer (it may be a scan). Paste the text instead.');
    }
    return { text, pages: doc.numPages, pagesRead };
  } finally {
    void doc.destroy();
  }
}
