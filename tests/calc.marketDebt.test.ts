import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TERMS,
  belowMarketRateValue,
  groupLoansByBuilding,
  monthsToMaturity,
  refinanceTest,
  todaysRate,
} from '../shared/marketDebt.js';
import { annualDebtService } from '../shared/deal.js';
import type { SecLoan, SecLoanProperty } from '../shared/records/types.js';

const RATES = { sofr: { rate: 0.043, date: '2026-12-04' }, t5: null, t10: { rate: 0.042, date: '2026-12-04' } };

function prop(p: Partial<SecLoanProperty> = {}): SecLoanProperty {
  return { name: null, address: null, city: 'New York', zip: null, typeCode: 'OF', bbl: '1000000001', rentableSf: null, occupancy: null, noi: null, dscr: null, valuation: null, valuationDate: null, financialsDate: null, tenants: [], ...p };
}
function loan(p: Partial<SecLoan> = {}): SecLoan {
  return { id: 'T1:1', trust: 'Test Trust 2019-C1', cik: '1', filingUrl: 'https://example.invalid/f', assetNumber: '1', balance: 100_000_000, originalAmount: null, rate: 0.04, maturity: '2027-06-01', paymentStatus: '0', paymentStatusLabel: 'Current', servicer: null, specialServicingDate: null, periodEnd: '2026-09-30', properties: [prop()], ...p };
}

describe('terms', () => {
  it('defaults match the spec', () => {
    expect(DEFAULT_TERMS).toMatchObject({ spread: 0.025, amortYears: 30, maxLtv: 0.6, minDscr: 1.3, minDebtYield: 0.095 });
  });
  it("today's rate = 10-year + spread, with the Treasury's date", () => {
    const r = todaysRate(RATES, DEFAULT_TERMS)!;
    expect(r.rate).toBeCloseTo(0.067, 10);
    expect(r.date).toBe('2026-12-04');
    expect(r.label).toContain('6.70%');
    expect(todaysRate({ sofr: null, t5: null, t10: null })).toBeNull();
  });
});

describe('refinanceTest', () => {
  it('debt yield binds with a high valuation', () => {
    const t = refinanceTest(100_000_000, 7_000_000, 300_000_000, DEFAULT_TERMS, 0.067)!;
    const dy = 7_000_000 / 0.095;
    const dscr = 7_000_000 / 1.3 / (annualDebtService(1_000_000, 0.067, 30) / 1_000_000);
    const expected = Math.floor(Math.min(dy, dscr, 180_000_000) / 10_000) * 10_000;
    expect(t.maxLoan).toBe(expected);
    expect(t.gap).toBe(100_000_000 - expected);
    expect(t.ltvSkipped).toBe(false);
    expect(t.notes.join(' ')).toContain('outside public trusts');
  });
  it('LTV binds when the valuation is low', () => {
    const t = refinanceTest(100_000_000, 9_000_000, 100_000_000, DEFAULT_TERMS, 0.067)!;
    expect(t.binding).toBe('ltv');
    expect(t.maxLoan).toBe(60_000_000);
    expect(t.gap).toBe(40_000_000);
  });
  it('skips LTV without a valuation and says so', () => {
    const t = refinanceTest(50_000_000, 9_000_000, null, DEFAULT_TERMS, 0.067)!;
    expect(t.ltvSkipped).toBe(true);
    expect(t.limits.map((l) => l.key)).not.toContain('ltv');
    expect(t.notes[0]).toContain('loan-to-value test was skipped');
    expect(t.gap).toBeLessThan(0);
  });
  it('null without NOI', () => expect(refinanceTest(1, null, 1, DEFAULT_TERMS, 0.06)).toBeNull());
});

describe('monthsToMaturity', () => {
  it('counts whole months', () => {
    expect(monthsToMaturity('2027-06-01', '2026-12-08')).toBe(5);
    expect(monthsToMaturity('2027-06-08', '2026-12-08')).toBe(6);
    expect(monthsToMaturity('2026-10-01', '2026-12-08')).toBe(-2);
    expect(monthsToMaturity(null, '2026-12-08')).toBeNull();
  });
});

describe('belowMarketRateValue', () => {
  it('PV of the monthly rate difference at today’s rate', () => {
    const v = belowMarketRateValue(100_000_000, 0.04, 0.067, 24);
    const m = (0.027 * 100_000_000) / 12;
    const r = 0.067 / 12;
    expect(v.monthlySaving).toBeCloseTo(m, 6);
    expect(v.value).toBeCloseTo((m * (1 - Math.pow(1 + r, -24))) / r, 4);
    expect(v.value).toBeLessThan(m * 24);
    expect(v.note).toContain('loan documents');
  });
  it('negative when the loan is above market; zero when matured', () => {
    expect(belowMarketRateValue(1_000_000, 0.08, 0.06, 12).value).toBeLessThan(0);
    expect(belowMarketRateValue(1_000_000, 0.04, 0.06, -3).value).toBe(0);
  });
});

describe('groupLoansByBuilding', () => {
  it('sums balance in public filings by BBL and lists unmatched loans', () => {
    const g = groupLoansByBuilding([
      loan({ id: 'A', balance: 60_000_000, maturity: '2028-01-01' }),
      loan({ id: 'B', balance: 40_000_000, maturity: '2027-01-01' }),
      loan({ id: 'C', balance: 10_000_000, properties: [prop({ bbl: '1000000002' }), prop({ bbl: '1000000003' })] }),
      loan({ id: 'D', properties: [prop({ bbl: null })] }),
    ]);
    const one = g.buildings.find((b) => b.bbl === '1000000001')!;
    expect(one.balance).toBe(100_000_000);
    expect(one.earliestMaturity).toBe('2027-01-01');
    expect(g.buildings.find((b) => b.bbl === '1000000002')!.multiPropertyLoans).toBe(1);
    expect(g.unmatched.map((l) => l.id)).toEqual(['D']);
  });
});
