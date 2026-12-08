// Debt on real buildings: today's terms from the Treasury curve plus a spread, the refinance test
// on a securitized loan's reported NOI and valuation (through the existing sizeLoan), months to
// maturity, the value of a below-market rate, and loans grouped by building.

import { sizeLoan, type Constraint, type SizingResult } from './debt.js';
import type { MarketRates, SecLoan } from './records/types.js';

export interface DebtTerms {
  /** Points over the index, as a decimal (0.025 = 2.50 points). Assumption. */
  spread: number;
  /** Which rate the spread sits on. */
  index: 't10' | 't5' | 'sofr';
  amortYears: number;
  maxLtv: number;
  minDscr: number;
  minDebtYield: number;
}

export const DEFAULT_TERMS: DebtTerms = {
  spread: 0.025,
  index: 't10',
  amortYears: 30,
  maxLtv: 0.6,
  minDscr: 1.3,
  minDebtYield: 0.095,
};

const INDEX_LABEL: Record<DebtTerms['index'], string> = {
  t10: '10-year Treasury par yield',
  t5: '5-year Treasury par yield',
  sofr: 'SOFR',
};

export interface TodaysRate {
  rate: number;
  indexRate: number;
  indexLabel: string;
  /** The publisher's date for the index value. */
  date: string;
  spread: number;
  label: string;
}

/** Index + spread, with the index's own date. Null when the index has not loaded. */
export function todaysRate(rates: MarketRates | null | undefined, terms: DebtTerms = DEFAULT_TERMS): TodaysRate | null {
  const idx = rates?.[terms.index];
  if (!idx || !Number.isFinite(idx.rate)) return null;
  const rate = idx.rate + terms.spread;
  const pct = (n: number) => (n * 100).toFixed(2);
  return {
    rate,
    indexRate: idx.rate,
    indexLabel: INDEX_LABEL[terms.index],
    date: idx.date,
    spread: terms.spread,
    label: `${pct(rate)}% = ${INDEX_LABEL[terms.index]} ${pct(idx.rate)}% on ${idx.date} + ${pct(terms.spread)} points (assumption)`,
  };
}

export const GAP_UNDERSTATED_NOTE =
  'The gap can be understated: part of the loan may sit outside public trusts (other notes, mezzanine debt), and only the publicly filed balance is counted.';
export const ASSUMPTION_NOTE = 'Whether a loan can be assumed is set by its loan documents.';

export interface RefinanceTest {
  maxLoan: number;
  binding: Constraint;
  bindingLabel: string;
  limits: SizingResult['limits'];
  /** Balance in public filings − largest new loan. Positive = a gap to fill. */
  gap: number;
  ltvSkipped: boolean;
  notes: string[];
}

/**
 * Largest new loan at today's terms on the reported NOI and valuation, and the gap against the
 * balance in public filings. Without a valuation the LTV test is skipped, and the result says so.
 * Null without a positive NOI.
 */
export function refinanceTest(
  loanBalance: number,
  noi: number | null,
  valuation: number | null,
  terms: DebtTerms,
  rate: number,
): RefinanceTest | null {
  if (noi == null || !(noi > 0)) return null;
  const ltvSkipped = valuation == null || !(valuation > 0);
  const sized = sizeLoan({
    price: ltvSkipped ? Number.POSITIVE_INFINITY : valuation,
    noi,
    rate,
    amortYears: terms.amortYears,
    maxLtv: terms.maxLtv,
    minDscr: terms.minDscr,
    minDebtYield: terms.minDebtYield,
  });
  if (!sized) return null;
  const limits = ltvSkipped ? sized.limits.filter((l) => l.key !== 'ltv') : sized.limits;
  const bind = limits.find((l) => l.key === sized.binding) ?? limits[0];
  const notes: string[] = [];
  if (ltvSkipped) notes.push('No reported valuation, so the loan-to-value test was skipped.');
  notes.push(GAP_UNDERSTATED_NOTE);
  return {
    maxLoan: sized.maxLoan,
    binding: sized.binding,
    bindingLabel: bind.label,
    limits,
    gap: loanBalance - sized.maxLoan,
    ltvSkipped,
    notes,
  };
}

/** Whole months from `now` to the maturity date (negative once past). Null without a date. */
export function monthsToMaturity(maturity: string | null | undefined, now: string): number | null {
  if (!maturity) return null;
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?/.exec(maturity);
  const n = /^(\d{4})-(\d{2})(?:-(\d{2}))?/.exec(now);
  if (!m || !n) return null;
  let months = (Number(m[1]) - Number(n[1])) * 12 + (Number(m[2]) - Number(n[2]));
  const md = Number(m[3] ?? 1);
  const nd = Number(n[3] ?? 1);
  if (months > 0 && md < nd) months -= 1;
  else if (months < 0 && md > nd) months += 1;
  return months;
}

/**
 * Present value of (today's rate − the loan's rate) × balance over the remaining months, treating
 * the loan as interest-only, discounted monthly at today's rate. Positive = the loan's rate is
 * below today's.
 */
export function belowMarketRateValue(
  balance: number,
  loanRate: number,
  todayRate: number,
  monthsRemaining: number,
): { value: number; monthlySaving: number; months: number; note: string } {
  const months = Math.max(0, Math.floor(monthsRemaining));
  const monthlySaving = ((todayRate - loanRate) * balance) / 12;
  const r = todayRate / 12;
  const annuity = months === 0 ? 0 : r === 0 ? months : (1 - Math.pow(1 + r, -months)) / r;
  return { value: monthlySaving * annuity, monthlySaving, months, note: ASSUMPTION_NOTE };
}

export interface LoanGroup {
  bbl: string;
  loans: SecLoan[];
  /** "Balance in public filings": the sum of the loans' latest reported balances. */
  balance: number;
  earliestMaturity: string | null;
  /** Loans that also cover other properties: the whole balance is shown, not an allocation. */
  multiPropertyLoans: number;
}

/** Group securitized loans by the building (BBL) of each property. Loans with no matched BBL are listed apart. */
export function groupLoansByBuilding(loans: SecLoan[]): { buildings: LoanGroup[]; unmatched: SecLoan[] } {
  const by = new Map<string, LoanGroup>();
  const unmatched: SecLoan[] = [];
  for (const loan of loans) {
    const bbls = [...new Set(loan.properties.map((p) => p.bbl).filter((b): b is string => !!b))];
    if (bbls.length === 0) {
      unmatched.push(loan);
      continue;
    }
    for (const bbl of bbls) {
      const g = by.get(bbl) ?? { bbl, loans: [], balance: 0, earliestMaturity: null, multiPropertyLoans: 0 };
      if (g.loans.some((l) => l.id === loan.id)) continue;
      g.loans.push(loan);
      g.balance += loan.balance ?? 0;
      if (loan.maturity && (!g.earliestMaturity || loan.maturity < g.earliestMaturity)) g.earliestMaturity = loan.maturity;
      if (loan.properties.length > 1) g.multiPropertyLoans += 1;
      by.set(bbl, g);
    }
  }
  const buildings = [...by.values()].sort(
    (a, b) => (a.earliestMaturity ?? '9999').localeCompare(b.earliestMaturity ?? '9999') || b.balance - a.balance,
  );
  return { buildings, unmatched };
}
