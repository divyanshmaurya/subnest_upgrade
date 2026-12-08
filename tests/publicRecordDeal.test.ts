import { describe, expect, it } from 'vitest';
import { extractionFromPublicRecord, OTHER_TENANTS } from '../shared/publicRecordDeal.js';
import { quoteAppearsIn } from '../shared/grounding.js';
import type { Building, SecLoan } from '../shared/records/types.js';

// Made-up building and loan in the shape the sync writes.
const b = { bbl: '1000000001', address: '1 EXAMPLE PLAZA', zip: '10001', bldgClass: 'O4', floors: 20, yearBuilt: 1960, yearAltered: 1999, grossSf: 400000, submarket: 'Midtown' } as unknown as Building;
const loan = {
  id: 'x', trust: 'Example Trust', cik: '1', filingUrl: 'https://example.com', assetNumber: '7', balance: 1, originalAmount: 1, rate: 0.04, maturity: '2027-01-01',
  paymentStatus: null, paymentStatusLabel: null, servicer: null, specialServicingDate: null, periodEnd: '2026-10-31',
  properties: [{ name: null, address: null, city: null, zip: null, typeCode: 'OF', bbl: '1000000001', rentableSf: 380000, occupancy: 0.9, noi: 12000000, dscr: 1.5, valuation: null, valuationDate: null, financialsDate: '2026-06-30',
    tenants: [{ name: 'Tenant A', sf: 100000, leaseEnd: '2030-12-31' }, { name: 'Tenant B', sf: 50000, leaseEnd: null }] }],
} as SecLoan;

describe('extractionFromPublicRecord', () => {
  it('fills fields from the loan report and grounds every quote in the source text', () => {
    const r = extractionFromPublicRecord({ building: b, loan });
    expect(r.extraction.fields.rentableSf.value).toBe(380000);
    expect(r.extraction.fields.statedNoi.value).toBe(12000000);
    expect(r.extraction.fields.statedOccupancy.value).toBe(90);
    expect(r.extraction.fields.askingPrice.value).toBeNull();
    for (const f of Object.values(r.extraction.fields)) if (f.value != null) expect(quoteAppearsIn(f.quote, r.sourceText)).toBe(true);
    for (const row of r.extraction.rentRoll) expect(quoteAppearsIn(row.quote, r.sourceText)).toBe(true);
  });
  it('adds a remainder row for tenants the filing does not itemize, and the vacancy', () => {
    const rr = extractionFromPublicRecord({ building: b, loan }).extraction.rentRoll;
    expect(rr.map((r) => r.tenant)).toEqual(['Tenant A', 'Tenant B', OTHER_TENANTS, 'Vacant']);
    expect(rr.find((r) => r.tenant === OTHER_TENANTS)!.sf).toBe(380000 * 0.9 - 150000);
    expect(rr.reduce((s, r) => s + (r.sf ?? 0), 0)).toBe(380000);
  });
  it('falls back to gross area and benchmarking occupancy without a loan', () => {
    const r = extractionFromPublicRecord({ building: b, report: { bbl: b.bbl, year: 2024, occupancy: 85 } as never });
    expect(r.extraction.fields.rentableSf.value).toBe(400000);
    expect(r.extraction.fields.rentableSf.quote).toMatch(/gross, not rentable/);
    expect(r.extraction.fields.statedOccupancy.value).toBe(85);
    expect(r.extraction.rentRoll).toEqual([]);
  });
});

import { quickUnderwriteBuilding } from '../shared/marketUnderwrite.js';
describe('quickUnderwriteBuilding', () => {
  it('runs the in-place and value-add cases from a price, NOI and occupancy', () => {
    const u = quickUnderwriteBuilding({ id: 'b', price: 200_000_000, noi: 12_000_000, occupancy: 0.8, grossSf: 400000 });
    expect(u.capRate).toBeCloseTo(0.06);
    expect(u.pricePerArea).toBe(500);
    expect(u.inPlace?.leveredIrr).not.toBeNull();
    expect(u.stabilizedNoi).toBeCloseTo(12_000_000 * (0.92 / 0.8));
  });
  it('says so when there is no NOI', () => {
    expect(quickUnderwriteBuilding({ id: 'b', price: 1, noi: null, occupancy: null, grossSf: null }).inPlace).toBeNull();
  });
});
