import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { buildXlsx, colName, safeSheetName } from '../shared/xlsx.js';
import { dealWorkbook, workbookFileName } from '../shared/dealWorkbook.js';
import { computeDealMetrics, reviewFlags } from '../shared/deal.js';
import { analyzeReturns, DEFAULT_RETURNS } from '../shared/returns.js';
import { SAMPLE_EXTRACTION } from '../src/data/sampleExtraction.js';
import { SAMPLE_MEMO_TEXT } from '../src/data/sampleMemo.js';

const FIN = { ltv: 0.6, rate: 0.0625, amortYears: 30 };

function sampleBook() {
  const m = computeDealMetrics(SAMPLE_EXTRACTION, FIN, '2026-12-01');
  return dealWorkbook({
    extraction: SAMPLE_EXTRACTION,
    metrics: m,
    financing: FIN,
    review: reviewFlags(SAMPLE_EXTRACTION, m.checks, SAMPLE_MEMO_TEXT),
    returns: analyzeReturns(SAMPLE_EXTRACTION, m.asOf, FIN, DEFAULT_RETURNS),
    sourceLabel: 'Sample offering memo (fictional)',
    generatedOn: '2026-12-06',
  });
}

describe('xlsx writer', () => {
  it('names columns like Excel', () => {
    expect(colName(0)).toBe('A');
    expect(colName(25)).toBe('Z');
    expect(colName(26)).toBe('AA');
    expect(colName(701)).toBe('ZZ');
  });

  it('cleans and de-duplicates sheet names', () => {
    const used = new Set<string>();
    expect(safeSheetName('Rent roll [draft]?', used)).toBe('Rent roll  draft');
    expect(safeSheetName('Summary', used)).toBe('Summary');
    expect(safeSheetName('summary', used)).toBe('summary 2');
    expect(safeSheetName('x'.repeat(40), used)).toHaveLength(31);
  });

  it('writes a valid package with escaped text and typed numbers', () => {
    const bytes = buildXlsx([{ name: 'A & B', rows: [['Tenant <LLC> & "Co"', { v: 0.0643, fmt: 'pct' }, 1200], [null, { v: 'bold', bold: true }]] }]);
    const files = unzipSync(bytes);
    expect(Object.keys(files).sort()).toEqual(
      ['[Content_Types].xml', '_rels/.rels', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml'].sort(),
    );
    const sheet = strFromU8(files['xl/worksheets/sheet1.xml']);
    expect(sheet).toContain('Tenant &lt;LLC&gt; &amp; &quot;Co&quot;');
    expect(sheet).toContain('<c r="B1" s="6"><v>0.0643</v></c>');
    expect(sheet).toContain('<c r="C1"><v>1200</v></c>');
    expect(sheet).toContain('<c r="B2" s="1" t="inlineStr">');
    expect(strFromU8(files['xl/workbook.xml'])).toContain('name="A &amp; B"');
  });
});

describe('deal workbook', () => {
  it('has the summary, fields, rent roll, cash flow and sensitivity sheets', () => {
    const book = sampleBook();
    expect(book.map((s) => s.name)).toEqual(['Summary', 'Extracted fields', 'Rent roll', 'Cash flow', 'Sensitivity']);
    const rr = book[2].rows;
    expect(rr).toHaveLength(1 + SAMPLE_EXTRACTION.rentRoll.length + 1);
    const total = rr[rr.length - 1];
    expect(total[5]).toMatchObject({ v: 19_514_750 });
    const xml = strFromU8(unzipSync(buildXlsx(book))['xl/worksheets/sheet1.xml']);
    expect(xml).toContain('The Calloway Building — underwriting summary');
    expect(xml).toContain('Going-in cap rate');
  });

  it('makes a safe file name', () => {
    expect(workbookFileName('The Calloway Building')).toBe('The Calloway Building - SubNest underwriting.xlsx');
    expect(workbookFileName('A/B: C?')).toBe('AB C - SubNest underwriting.xlsx');
    expect(workbookFileName(null)).toBe('Deal - SubNest underwriting.xlsx');
  });
});
