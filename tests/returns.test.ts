import { describe, expect, it } from 'vitest';
import {
  analyzeReturns,
  capitalReturns,
  DEFAULT_RETURNS,
  defaultExitCap,
  expiryMonth,
  irr,
  loanBalance,
  maxPriceForIrr,
  npv,
  projectOperations,
  resolveAssumptions,
  type ReturnsAssumptions,
} from '../shared/returns.js';
import { annualDebtService } from '../shared/deal.js';
import type { MemoExtraction, RentRollRow } from '../shared/types.js';
import { SAMPLE_EXTRACTION } from '../src/data/sampleExtraction.js';

const AS_OF = '2026-12-01';
const FIN = { ltv: 0.6, rate: 0.0625, amortYears: 30 };

function row(p: Partial<RentRollRow> & { id: string }): RentRollRow {
  return {
    suite: p.id,
    floor: '1',
    tenant: 'Tenant ' + p.id,
    vacant: false,
    sf: 12_000,
    rentPsf: 50,
    leaseStart: '2020-01-01',
    leaseEnd: '2040-01-01',
    quote: '',
    confidence: 'high',
    ...p,
  };
}

function deal(rows: RentRollRow[], opex = 200_000): MemoExtraction {
  const ex: MemoExtraction = JSON.parse(JSON.stringify(SAMPLE_EXTRACTION));
  ex.rentRoll = rows;
  ex.fields.operatingExpenses = { value: opex, quote: '', confidence: 'high' };
  return ex;
}

const A = (o: Partial<ReturnsAssumptions> = {}): ReturnsAssumptions => ({
  ...DEFAULT_RETURNS,
  marketRentPsf: 60,
  marketRentGrowth: 0,
  expenseGrowth: 0,
  ...o,
});

function ops(ex: MemoExtraction, a: ReturnsAssumptions) {
  const o = projectOperations(ex, AS_OF, resolveAssumptions(a, ex));
  if ('error' in o) throw new Error(o.error);
  return o;
}

describe('IRR and NPV', () => {
  it('finds textbook IRRs', () => {
    expect(irr([-100, 110])).toBeCloseTo(0.1, 6);
    expect(irr([-1000, 100, 100, 1100])).toBeCloseTo(0.1, 6);
    expect(irr([-1000, 0, 0, 0, 0, 1610.51])).toBeCloseTo(0.1, 5);
    expect(irr([-100, 50, 40, 30])).toBeCloseTo(0.10652, 4);
  });

  it('returns null when flows never change sign', () => {
    expect(irr([100, 10])).toBeNull();
    expect(irr([-100, -10])).toBeNull();
  });

  it('NPV at the IRR is zero', () => {
    const flows = [-118e6, 5e6, 6e6, 6.5e6, 7e6, 130e6];
    expect(npv(irr(flows)!, flows)).toBeCloseTo(0, 0);
  });
});

describe('loan balance', () => {
  it('is the full loan when interest-only', () => {
    expect(loanBalance(70e6, 0.06, 0, 5)).toBe(70e6);
  });

  it('matches a month-by-month amortization schedule', () => {
    const loan = 70_800_000;
    const rate = 0.0625;
    const pmt = annualDebtService(loan, rate, 30) / 12;
    let b = loan;
    for (let i = 0; i < 60; i++) b = b * (1 + rate / 12) - pmt;
    expect(loanBalance(loan, rate, 30, 5)).toBeCloseTo(b, 2);
  });

  it('is paid off at the end of the amortization term', () => {
    expect(loanBalance(1e6, 0.05, 10, 10)).toBeCloseTo(0, 2);
  });
});

describe('lease-by-lease projection', () => {
  it('counts months to expiry from the as-of date', () => {
    expect(expiryMonth(AS_OF, '2027-03-31', 200)).toBe(4);
    expect(expiryMonth(AS_OF, '2026-11-30', 200)).toBe(0); // already expired: holdover
    expect(expiryMonth(AS_OF, '2026-12-31', 200)).toBe(1);
  });

  it('keeps a long lease at its in-place rent', () => {
    const o = ops(deal([row({ id: 'a' })]), A());
    expect(o.years).toHaveLength(6);
    for (const y of o.years) {
      expect(y.inPlaceRent).toBeCloseTo(600_000, 6);
      expect(y.marketRent).toBe(0);
      expect(y.noi).toBeCloseTo(400_000, 6);
    }
  });

  it('leases a vacant suite after the downtime, at market rent, with new-lease costs', () => {
    const o = ops(deal([row({ id: 'v', tenant: 'Vacant', vacant: true, rentPsf: null, leaseEnd: null })]), A({ downtimeMonths: 6 }));
    expect(o.years[0].inPlaceRent).toBe(0);
    expect(o.years[0].marketRent).toBeCloseTo((12_000 * 60 * 6) / 12, 6);
    expect(o.years[1].marketRent).toBeCloseTo(12_000 * 60, 6);
    expect(o.years[0].leasingCosts).toBeCloseTo(12_000 * 90, 6);
    expect(o.years[1].leasingCosts).toBe(0);
  });

  it('blends renewal and re-leasing at expiry by the renewal probability', () => {
    const o = ops(deal([row({ id: 'e', leaseEnd: '2027-03-31' })]), A({ renewalProb: 0.5, downtimeMonths: 12 }));
    const y1 = o.years[0];
    expect(y1.inPlaceRent).toBeCloseTo((12_000 * 50 * 4) / 12, 6);
    // 8 months of the renewal half at market; the re-let half is still dark.
    expect(y1.marketRent).toBeCloseTo((0.5 * 12_000 * 60 * 8) / 12, 6);
    expect(y1.leasingCosts).toBeCloseTo(0.5 * 40 * 12_000, 6);
    // Year 2: months 12-15 renewal half only; months 16-23 both halves.
    expect(o.years[1].marketRent).toBeCloseTo((12_000 * 60 * (0.5 * 4 + 8)) / 12, 6);
    expect(o.years[1].leasingCosts).toBeCloseTo(0.5 * 90 * 12_000, 6);
  });

  it('steps market rent and expenses up each year', () => {
    const ex = deal([row({ id: 'v', tenant: 'Vacant', vacant: true, rentPsf: null, leaseEnd: null })]);
    const o = ops(ex, A({ downtimeMonths: 0, marketRentGrowth: 0.03, expenseGrowth: 0.04 }));
    expect(o.years[2].marketRent).toBeCloseTo(12_000 * 60 * 1.03 ** 2, 4);
    expect(o.years[2].expenses).toBeCloseTo(200_000 * 1.04 ** 2, 4);
  });
});

describe('capital returns', () => {
  it('unlevered IRR equals the cap rate for flat NOI bought and sold at the same cap', () => {
    const o = ops(deal([row({ id: 'a' })]), A({ exitCap: 0.05 }));
    const r = capitalReturns(o, 400_000 / 0.05, { ltv: 0, rate: 0.06, amortYears: 30 });
    expect(r.exitValue).toBeCloseTo(8_000_000, 4);
    // Selling costs (2%) pull the IRR just under 5%.
    expect(r.unleveredIrr!).toBeLessThan(0.05);
    expect(r.unleveredIrr!).toBeGreaterThan(0.046);
    const noCost = capitalReturns(ops(deal([row({ id: 'a' })]), A({ exitCap: 0.05, sellingCosts: 0 })), 8_000_000, { ltv: 0, rate: 0.06, amortYears: 30 });
    expect(noCost.unleveredIrr!).toBeCloseTo(0.05, 6);
    expect(noCost.leveredIrr!).toBeCloseTo(0.05, 6);
  });

  it('builds levered flows from equity, debt service and the loan payoff', () => {
    const o = ops(deal([row({ id: 'a' })]), A({ exitCap: 0.05, holdYears: 5 }));
    const r = capitalReturns(o, 8_000_000, FIN);
    expect(r.equity).toBeCloseTo(3_200_000, 4);
    expect(r.leveredFlows[0]).toBeCloseTo(-3_200_000, 4);
    expect(r.leveredFlows[1]).toBeCloseTo(400_000 - r.debtService, 4);
    expect(r.leveredFlows[5]).toBeCloseTo(400_000 - r.debtService + r.netSale - r.loanBalanceAtExit, 4);
    expect(r.equityMultiple!).toBeCloseTo(r.leveredFlows.slice(1).reduce((s, x) => s + x, 0) / 3_200_000, 8);
  });

  it('finds the highest price that still earns the target levered IRR', () => {
    const o = ops(SAMPLE_EXTRACTION, A({ marketRentPsf: null, marketRentGrowth: 0.03, expenseGrowth: 0.03 }));
    const p = maxPriceForIrr(o, 118_000_000, FIN, 0.08)!;
    expect(p).toBeGreaterThan(0);
    expect(capitalReturns(o, p, FIN).leveredIrr!).toBeGreaterThanOrEqual(0.08);
    expect(capitalReturns(o, p + 200_000, FIN).leveredIrr!).toBeLessThan(0.08);
  });
});

describe('sample deal', () => {
  const res = analyzeReturns(SAMPLE_EXTRACTION, AS_OF, FIN, DEFAULT_RETURNS);
  if ('error' in res) throw new Error(res.error);

  it('derives market rent and exit cap from the data', () => {
    expect(res.ops.assumptions.marketRentPsf).toBe(68); // $68.35 average in-place rent
    expect(res.ops.assumptions.exitCap).toBeCloseTo(0.0670, 6); // 6.43% + 25 bps, to 5 bps
    expect(defaultExitCap(null)).toBe(0.0675);
  });

  it('starts from the rent roll: year-one in-place rent is at most the in-place total', () => {
    expect(res.ops.years[0].inPlaceRent).toBeLessThanOrEqual(19_514_750 + 1e-6);
    expect(res.ops.years[0].inPlaceRent).toBeGreaterThan(17_000_000);
    expect(res.ops.years[0].expenses).toBe(11_925_000);
  });

  it('produces finite returns and a monotone sensitivity grid', () => {
    expect(res.base.leveredIrr).not.toBeNull();
    expect(res.base.unleveredIrr).not.toBeNull();
    const mid = res.grid.cells[2];
    for (let i = 1; i < mid.length; i++) expect(mid[i].leveredIrr!).toBeLessThan(mid[i - 1].leveredIrr!);
    const col = res.grid.cells.map((r) => r[3].leveredIrr!);
    for (let i = 1; i < col.length; i++) expect(col[i]).toBeLessThan(col[i - 1]);
    expect(res.grid.cells[2][3].leveredIrr).toBeCloseTo(res.base.leveredIrr!, 10);
  });

  it('reports an error without an asking price', () => {
    const ex: MemoExtraction = JSON.parse(JSON.stringify(SAMPLE_EXTRACTION));
    ex.fields.askingPrice = { value: null, quote: '', confidence: 'low' };
    expect(analyzeReturns(ex, AS_OF, FIN, DEFAULT_RETURNS)).toHaveProperty('error');
  });
});
