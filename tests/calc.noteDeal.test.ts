import { describe, expect, it } from 'vitest';
import { analyzeNoteDeal, deedInLieu, payoffAtPar, type NoteDealInputs } from '../shared/noteDeal.js';

const IN: NoteDealInputs = {
  unpaidBalance: 100_000_000,
  pricePct: 0.8,
  legalClosingCosts: 1_000_000,
  monthsToResolution: 12,
  monthlyCarry: 50_000,
  areaSf: 400_000,
  areaBasis: 'gross_city',
  lastSale: { price: 200_000_000, date: '2015-06-01' },
  reportedNoi: 6_000_000,
};

describe('noteDeal', () => {
  it('basis, basis per SF with its area basis, discount to last sale, cap rate at basis', () => {
    const r = analyzeNoteDeal(IN);
    expect(r.purchasePrice).toBe(80_000_000);
    expect(r.basis).toBe(81_600_000);
    expect(r.basisPerSf).toBe(204);
    expect(r.basisLabel).toBe('per Gross SF (city record)');
    expect(r.discountToLastSale).toBeCloseTo(1 - 81.6 / 200, 12);
    expect(r.lastSaleDate).toBe('2015-06-01');
    expect(r.capRateAtBasis).toBeCloseTo(6 / 81.6, 12);
  });
  it('payoff at par: IRR and multiple', () => {
    const p = payoffAtPar(IN, 12);
    expect(p.flows).toHaveLength(13);
    expect(p.flows[0]).toBe(-81_000_000);
    expect(p.flows[12]).toBe(100_000_000 - 50_000);
    expect(p.multiple).toBeCloseTo(100_000_000 / 81_600_000, 10);
    // Annual IRR ≈ 23% for ~1.23x in a year.
    expect(p.irr!).toBeGreaterThan(0.2);
    expect(p.irr!).toBeLessThan(0.27);
    expect(p.profit).toBe(18_400_000);
  });
  it('payoff in month 1 with no carry: IRR = (par/price)^12 − 1', () => {
    const p = payoffAtPar({ ...IN, legalClosingCosts: 0, monthlyCarry: 0 }, 1);
    expect(p.irr!).toBeCloseTo(Math.pow(1 / 0.8, 12) - 1, 5);
  });
  it('deed in lieu hands the basis to the returns model', () => {
    const d = deedInLieu(IN, 18);
    expect(d.basis).toBe(80_000_000 + 1_000_000 + 50_000 * 18);
    expect(d.priceOverride).toBe(d.basis);
  });
  it('unknown area, last sale or NOI → null', () => {
    const r = analyzeNoteDeal({ ...IN, areaSf: 0, lastSale: null, reportedNoi: null, areaBasis: 'rentable_sec' });
    expect(r.basisPerSf).toBeNull();
    expect(r.discountToLastSale).toBeNull();
    expect(r.capRateAtBasis).toBeNull();
    expect(r.basisLabel).toBe('per Rentable SF (SEC filing)');
  });
});
