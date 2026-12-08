import { describe, expect, it } from 'vitest';
import { compareQuotes, interestOver, quoteRate, type LoanQuote, type QuoteContext } from '../shared/loanQuotes.js';
import { annualDebtService } from '../shared/deal.js';

const RATES = { sofr: { rate: 0.043, date: '2026-12-04' }, t5: { rate: 0.04, date: '2026-12-04' }, t10: { rate: 0.042, date: '2026-12-04' } };
const CTX: QuoteContext = { noi: 10_000_000, value: 200_000_000, existingLoanBalance: 80_000_000, rates: RATES };

const q = (p: Partial<LoanQuote> & { id: string }): LoanQuote => ({
  lender: `Lender ${p.id}`, amount: 90_000_000, rateType: 'fixed', fixedRate: 0.065, ioMonths: 0, amortYears: 30, termYears: 10, origFeePct: 0.01, exitFeePct: 0, reserves: 500_000, ...p,
});

describe('quoteRate', () => {
  it('fixed, floating with the index date, and overrides', () => {
    expect(quoteRate(q({ id: 'a' }), RATES).rate).toBe(0.065);
    const f = quoteRate(q({ id: 'b', rateType: 'floating', spread: 0.025 }), RATES);
    expect(f.rate).toBeCloseTo(0.068, 12);
    expect(f.label).toContain('SOFR');
    expect(f.label).toContain('2026-12-04');
    expect(quoteRate(q({ id: 'c', rateType: 'floating', index: 't10', spread: 0.02 }), RATES).rate).toBeCloseTo(0.062, 12);
    expect(quoteRate(q({ id: 'd', rateType: 'floating', indexRate: 0.05, spread: 0.02 }), null).rate).toBeCloseTo(0.07, 12);
    expect(quoteRate(q({ id: 'e', rateType: 'floating', spread: 0.02 }), null).rate).toBeNull();
  });
});

describe('interestOver', () => {
  it('interest-only equals balance × rate', () => {
    expect(interestOver(1_000_000, 0.06, 12, 30, 12)).toBeCloseTo(60_000, 6);
    expect(interestOver(1_000_000, 0.06, 0, 0, 24)).toBeCloseTo(120_000, 6);
  });
  it('amortizing pays less interest than IO', () => {
    expect(interestOver(1_000_000, 0.06, 0, 30, 12)).toBeLessThan(60_000);
  });
});

describe('compareQuotes', () => {
  const { results, warnings } = compareQuotes(
    [
      q({ id: 'A' }),
      q({ id: 'B', fixedRate: 0.06, origFeePct: 0.02, exitFeePct: 0.01, termYears: 5, ioMonths: 24 }),
      q({ id: 'C', rateType: 'floating', spread: 0.02, amortYears: 0, termYears: 3, amount: 150_000_000 }),
    ],
    CTX,
  );
  const by = (id: string) => results.find((r) => r.id === id)!;

  it('no warnings for three quotes', () => expect(warnings).toEqual([]));

  it('proceeds, net proceeds, debt service, DSCR, DY', () => {
    const a = by('A');
    expect(a.proceeds).toBe(90_000_000);
    expect(a.origFee).toBe(900_000);
    expect(a.netProceeds).toBe(90_000_000 - 900_000 - 500_000);
    const ds = annualDebtService(90_000_000, 0.065, 30);
    expect(a.annualDebtService).toBeCloseTo(ds, 4);
    expect(a.dscr).toBeCloseTo(10_000_000 / ds, 10);
    expect(a.debtYield).toBeCloseTo(10_000_000 / 90_000_000, 12);
    expect(a.cashOutIn).toBe(a.netProceeds - 80_000_000);
  });

  it('sizes down to what the tests allow', () => {
    const c = by('C');
    expect(c.sizingLimited).toBe(true);
    expect(c.proceeds).toBeLessThan(150_000_000);
    expect(c.bindingTest).toBeTruthy();
    expect(c.notes.join(' ')).toContain('Sized down');
  });

  it('IO months make year-one debt service interest-only', () => {
    expect(by('B').annualDebtService).toBeCloseTo(90_000_000 * 0.06, 4);
    expect(by('B').amortizingDebtService).toBeGreaterThan(by('B').annualDebtService);
  });

  it('all-in rate spreads fees over the term; 3- and 5-year cost include fees', () => {
    const b = by('B');
    expect(b.allInRate).toBeCloseTo(0.06 + 0.03 / 5, 12);
    expect(b.cost3y).toBeCloseTo(interestOver(90_000_000, 0.06, 24, 30, 36) + 0.03 * 90_000_000, 4);
    expect(b.cost5y).toBeGreaterThan(b.cost3y);
    const c = by('C');
    expect(c.cost5y).toBeCloseTo(c.cost3y, 6); // 3-year term: the 5-year cost runs to maturity
    expect(c.notes.join(' ')).toContain('shorter than 5 years');
  });

  it('ranks by all-in rate', () => {
    expect(results.map((r) => r.rank)).toEqual([1, 2, 3]);
    const rates = results.map((r) => r.allInRate!);
    expect([...rates].sort((x, y) => x - y)).toEqual(rates);
  });

  it('warns outside two to five quotes; skips LTV without a value', () => {
    expect(compareQuotes([q({ id: 'x' })], CTX).warnings).toEqual(['Compare two to five quotes.']);
    const r = compareQuotes([q({ id: 'x' }), q({ id: 'y' })], { ...CTX, value: null });
    expect(r.results[0].notes.join(' ')).toContain('loan-to-value test was skipped');
  });
});
