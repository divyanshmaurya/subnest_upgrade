import { describe, expect, it } from 'vitest';
import { lenderActivity } from '../shared/lenderActivity.js';
import type { RecordedDocument } from '../shared/records/types.js';

const d = (id: string, docClass: RecordedDocument['docClass'], date: string, amount: number | null, lenders: string[]): RecordedDocument => ({
  id, bbl: '1000000001', docType: 'MTGE', docLabel: 'Mortgage', docClass, documentDate: date, recordedOn: date, amount,
  party1: ['Borrower LLC'], party2: lenders, roles: ['Borrower', 'Lender'], goodThrough: null,
});

describe('lenderActivity', () => {
  const docs = [
    d('1', 'mortgage', '2024-02-01', 10_000_000, ['Lender A, N.A.']),
    d('2', 'mortgage', '2024-06-01', 30_000_000, ['LENDER A NA']),
    d('3', 'mortgage', '2024-09-01', 20_000_000, ['Lender A N.A.']),
    d('4', 'mortgage', '2025-03-01', 50_000_000, ['Lender A NA', 'Lender B']),
    d('5', 'assignment', '2025-04-01', 99_000_000, ['Lender C']),
    d('6', 'deed', '2025-05-01', 99_000_000, ['Buyer']),
    d('7', 'mortgage', '2023-01-01', null, ['Lender D']),
  ];
  const r = lenderActivity(docs, 5_000_000);

  it('groups mortgage-class documents by lender and year', () => {
    expect(r.mortgages).toBe(4);
    const a = r.lenders.find((l) => l.lender === 'LENDER A NA')!;
    expect(a.count).toBe(4);
    expect(a.total).toBe(110_000_000);
    expect(a.median).toBe(25_000_000);
    const y2024 = a.years.find((y) => y.year === 2024)!;
    expect(y2024).toMatchObject({ count: 3, total: 60_000_000, median: 20_000_000 });
    expect(y2024.docIds).toEqual(['1', '2', '3']);
    expect(r.lenders.find((l) => l.lender === 'LENDER B')!.total).toBe(50_000_000);
    expect(r.lenders.some((l) => l.lender === 'LENDER C')).toBe(false);
  });
  it('states the threshold, the date range and the multiple-names caveat', () => {
    expect(r.from).toBe('2024-02-01');
    expect(r.to).toBe('2025-03-01');
    expect(r.note).toContain('$5,000,000 or more');
    expect(r.note).toContain('2024-02-01 to 2025-03-01');
    expect(r.note).toContain('several recorded names');
  });
  it('counts a mortgage over several lots once', () => {
    const one = d('8', 'mortgage', '2024-01-01', 40_000_000, ['Lender E']);
    const x = lenderActivity([one, { ...one, bbl: '1000000002' }, { ...one, bbl: '1000000003' }]);
    expect(x.mortgages).toBe(1);
    expect(x.lenders[0]).toMatchObject({ count: 1, total: 40_000_000, median: 40_000_000 });
  });
  it('sorts by total', () => {
    expect(r.lenders[0].lender).toBe('LENDER A NA');
  });
});
