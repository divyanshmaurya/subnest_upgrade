// Builds tests/fixtures/sample-offering-memo.pdf (a test input) from the sample memo text: a small, dependency-free
// PDF writer (standard fonts, WinAnsi encoding, text only). Deterministic output, so the test
// can check the committed file still matches the text. Regenerate with `npm run sample-pdf`.

const PAGE_W = 612;
const PAGE_H = 792;
const MARGIN = 56;
const BOTTOM = 64;

type Style = 'title' | 'heading' | 'body' | 'table' | 'small';

const STYLE: Record<Style, { font: 'F1' | 'F2' | 'F3'; size: number; lead: number; before: number }> = {
  title: { font: 'F2', size: 15, lead: 20, before: 6 },
  heading: { font: 'F2', size: 10.5, lead: 15, before: 9 },
  body: { font: 'F1', size: 9.5, lead: 13, before: 0 },
  table: { font: 'F3', size: 7.6, lead: 10.5, before: 0 },
  small: { font: 'F1', size: 7.5, lead: 10, before: 4 },
};

/** WinAnsi bytes for the few non-ASCII characters the memo uses. */
const WIN_ANSI: Record<string, number> = { 'é': 0xe9, '—': 0x97, '–': 0x96, '’': 0x92, '‘': 0x91, '“': 0x93, '”': 0x94, '·': 0xb7, '•': 0x95 };

function pdfString(s: string): string {
  let out = '(';
  for (const ch of s) {
    if (ch === '(' || ch === ')' || ch === '\\') out += `\\${ch}`;
    else if (ch.charCodeAt(0) < 128) out += ch;
    else if (WIN_ANSI[ch] != null) out += `\\${WIN_ANSI[ch].toString(8)}`;
    else out += '?';
  }
  return `${out})`;
}

/** Conservative Helvetica width estimate (em units), only used to wrap lines. */
function textWidth(s: string, size: number, mono: boolean): number {
  if (mono) return s.length * 0.6 * size;
  let w = 0;
  for (const ch of s) {
    if (ch === ' ') w += 0.28;
    else if (/[A-Z]/.test(ch)) w += 0.7;
    else if (/[a-z]/.test(ch)) w += /[mw]/.test(ch) ? 0.85 : /[ijlft]/.test(ch) ? 0.3 : 0.56;
    else if (/[0-9]/.test(ch)) w += 0.56;
    else if (/[—%&@]/.test(ch)) w += 0.95;
    else w += 0.36;
  }
  return w * size;
}

function wrap(line: string, size: number, mono: boolean, max: number): string[] {
  if (textWidth(line, size, mono) <= max) return [line];
  const words = line.split(' ');
  const out: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (textWidth(next, size, mono) > max && cur) {
      out.push(cur);
      cur = w;
    } else {
      cur = next;
    }
  }
  if (cur) out.push(cur);
  return out;
}

function styleOf(line: string, index: number): Style {
  if (line.split(' | ').length >= 4) return 'table';
  if (line.startsWith('DISCLAIMER')) return 'small';
  if (index <= 4 && /^THE [A-Z ]+$/.test(line)) return 'title';
  if (/^\d+\. [A-Z]/.test(line) && line.length < 70) return 'heading';
  if (line.length < 70 && /[A-Z]/.test(line) && line === line.toUpperCase()) return 'heading';
  return 'body';
}

export function buildSamplePdf(text: string, footer: string): Uint8Array {
  const maxW = PAGE_W - 2 * MARGIN;
  const pages: string[][] = [[]];
  let y = PAGE_H - MARGIN;

  const lines = text.split('\n');
  lines.forEach((raw, i) => {
    const line = raw.trimEnd();
    if (!line) {
      y -= 6;
      return;
    }
    const st = STYLE[styleOf(line, i)];
    const mono = st.font === 'F3';
    const parts = wrap(line, st.size, mono, maxW);
    y -= st.before;
    for (const part of parts) {
      if (y - st.lead < BOTTOM) {
        pages.push([]);
        y = PAGE_H - MARGIN;
      }
      y -= st.lead;
      pages[pages.length - 1].push(`BT /${st.font} ${st.size} Tf ${MARGIN} ${y.toFixed(2)} Td ${pdfString(part)} Tj ET`);
    }
  });

  // Footer on every page.
  pages.forEach((ops, i) => {
    ops.push(`BT /F1 7 Tf ${MARGIN} 36 Td ${pdfString(`${footer} · Page ${i + 1} of ${pages.length}`)} Tj ET`);
  });

  const objects: string[] = [];
  const add = (body: string) => {
    objects.push(body);
    return objects.length;
  };
  const catalog = add('');
  const pagesObj = add('');
  const f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const f2 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const f3 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>');
  const kids: number[] = [];
  for (const ops of pages) {
    const stream = ops.join('\n');
    const content = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    kids.push(
      add(
        `<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R /F3 ${f3} 0 R >> >> /Contents ${content} 0 R >>`,
      ),
    );
  }
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
  objects[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
  const info = add('<< /Title (The Calloway Building - Offering Memorandum \\(fictional sample\\)) /Producer (SubNest prototype sample generator) >>');

  let pdf = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) pdf += `${String(o).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;

  const bytes = new Uint8Array(pdf.length);
  for (let i = 0; i < pdf.length; i++) bytes[i] = pdf.charCodeAt(i) & 0xff;
  return bytes;
}
