// Lender quote comparison: two to five quotes on one deal or asset. For each: the proceeds the
// sizing tests allow, net proceeds, debt service, coverage, debt yield, all-in yearly cost with
// fees spread over the term, cash out or in against the existing loan, and 3- and 5-year cost.

import { annualDebtService } from './deal.js';
import { sizeLoan } from './debt.js';
import { DEFAULT_TERMS } from './marketDebt.js';
import type { MarketRates } from './records/types.js';

export type RateIndex = 'sofr' | 't5' | 't10';

export interface LoanQuote {
  id: string;
  lender: string;
  /** Quoted loan amount. */
  amount: number;
  rateType: 'fixed' | 'floating';
  /** For fixed quotes. */
  fixedRate?: number;
  /** For floating quotes; defaults to SOFR. */
  index?: RateIndex;
  /** Overrides the index value from the rates source. */
  indexRate?: number;
  spread?: number;
  ioMonths: number;
  /** 0 = interest-only for the whole term. */
  amortYears: number;
  termYears: number;
  /** Share of the loan, e.g. 0.01. */
  origFeePct: number;
  exitFeePct: number;
  /** Reserves held back at closing, $. */
  reserves: number;
}

export interface QuoteContext {
  noi: number | null;
  /** Price or appraised value. Null = the LTV test is skipped. */
  value: number | null;
  existingLoanBalance: number | null;
  maxLtv?: number;
  minDscr?: number;
  minDebtYield?: number;
  rates: MarketRates | null;
}

export interface QuoteResult {
  id: string;
  lender: string;
  rate: number | null;
  rateLabel: string;
  quoted: number;
  /** min(quoted, what the sizing tests allow). */
  proceeds: number;
  sizingLimited: boolean;
  bindingTest: string | null;
  origFee: number;
  exitFee: number;
  netProceeds: number;
  /** First-year debt service (interest-only months then amortizing). */
  annualDebtService: number;
  /** Debt service once amortizing (equals interest-only when amortYears is 0). */
  amortizingDebtService: number;
  dscr: number | null;
  debtYield: number | null;
  /** Rate + fees ÷ term, as a share of the loan. */
  allInRate: number | null;
  /** First-year interest + fees ÷ term, $. */
  allInYearlyCost: number;
  /** Net proceeds − existing balance. Positive = cash out, negative = cash in. */
  cashOutIn: number | null;
  cost3y: number;
  cost5y: number;
  rank: number;
  notes: string[];
}

const INDEX_LABEL: Record<RateIndex, string> = { sofr: 'SOFR', t5: '5-year Treasury', t10: '10-year Treasury' };

export function quoteRate(q: LoanQuote, rates: MarketRates | null): { rate: number | null; label: string } {
  if (q.rateType === 'fixed') return q.fixedRate != null ? { rate: q.fixedRate, label: `${pct(q.fixedRate)} fixed` } : { rate: null, label: 'No rate' };
  const index = q.index ?? 'sofr';
  const src = rates?.[index] ?? null;
  const idx = q.indexRate ?? src?.rate ?? null;
  const spread = q.spread ?? 0;
  if (idx == null) return { rate: null, label: `${INDEX_LABEL[index]} unavailable + ${pct(spread)}` };
  const dated = q.indexRate == null && src ? ` on ${src.date}` : '';
  return { rate: idx + spread, label: `${INDEX_LABEL[index]} ${pct(idx)}${dated} + ${pct(spread)}` };
}

const pct = (n: number) => `${(n * 100).toFixed(2)}%`;

/** Interest paid over `months` with IO months first, then amortization. */
export function interestOver(loan: number, rate: number, ioMonths: number, amortYears: number, months: number): number {
  const r = rate / 12;
  let bal = loan;
  let interest = 0;
  const pmt = amortYears > 0 ? annualDebtService(loan, rate, amortYears) / 12 : 0;
  for (let m = 1; m <= months; m++) {
    const i = bal * r;
    interest += i;
    if (m > ioMonths && amortYears > 0) bal = Math.max(0, bal - (pmt - i));
  }
  return interest;
}

export function compareQuotes(quotes: LoanQuote[], ctx: QuoteContext): { results: QuoteResult[]; warnings: string[] } {
  const warnings: string[] = [];
  if (quotes.length < 2 || quotes.length > 5) warnings.push('Compare two to five quotes.');
  const maxLtv = ctx.maxLtv ?? DEFAULT_TERMS.maxLtv;
  const minDscr = ctx.minDscr ?? DEFAULT_TERMS.minDscr;
  const minDebtYield = ctx.minDebtYield ?? DEFAULT_TERMS.minDebtYield;

  const results: QuoteResult[] = quotes.slice(0, 5).map((q) => {
    const notes: string[] = [];
    const { rate, label } = quoteRate(q, ctx.rates);
    const quoted = Math.max(0, q.amount);
    let proceeds = quoted;
    let bindingTest: string | null = null;
    if (rate == null) notes.push('No rate: enter a fixed rate or an index value.');
    if (rate != null && ctx.noi != null && ctx.noi > 0) {
      const noValue = ctx.value == null || !(ctx.value > 0);
      const sized = sizeLoan({
        price: noValue ? Number.POSITIVE_INFINITY : ctx.value,
        noi: ctx.noi,
        rate,
        amortYears: q.amortYears,
        maxLtv,
        minDscr,
        minDebtYield,
      });
      if (noValue) notes.push('No value entered, so the loan-to-value test was skipped.');
      if (sized && sized.maxLoan < quoted) {
        proceeds = sized.maxLoan;
        bindingTest = sized.limits.find((l) => l.key === sized.binding)?.label ?? null;
        notes.push(`Sized down to ${Math.round(proceeds).toLocaleString('en-US')} by the ${bindingTest} test.`);
      }
    } else if (ctx.noi == null || !(ctx.noi > 0)) notes.push('No NOI entered, so the sizing tests were not run.');

    const origFee = proceeds * q.origFeePct;
    const exitFee = proceeds * q.exitFeePct;
    const netProceeds = proceeds - origFee - q.reserves;
    const r = rate ?? 0;
    const io = Math.max(0, Math.round(q.ioMonths));
    const ioDs = proceeds * r;
    const amortDs = q.amortYears > 0 ? annualDebtService(proceeds, r, q.amortYears) : ioDs;
    const ioIn1 = Math.min(12, io);
    const annualDs = (ioDs * ioIn1 + amortDs * (12 - ioIn1)) / 12;
    const termMonths = Math.max(1, Math.round(q.termYears * 12));
    const fees = origFee + exitFee;
    const firstYearInterest = interestOver(proceeds, r, io, q.amortYears, Math.min(12, termMonths));
    const costOver = (years: number) => {
      const months = Math.min(termMonths, years * 12);
      if (years * 12 > termMonths) notes.push(`The term is shorter than ${years} years: the ${years}-year cost runs to maturity.`);
      return interestOver(proceeds, r, io, q.amortYears, months) + fees;
    };
    return {
      id: q.id,
      lender: q.lender,
      rate,
      rateLabel: label,
      quoted,
      proceeds,
      sizingLimited: proceeds < quoted,
      bindingTest,
      origFee,
      exitFee,
      netProceeds,
      annualDebtService: annualDs,
      amortizingDebtService: amortDs,
      dscr: ctx.noi != null && amortDs > 0 ? ctx.noi / amortDs : null,
      debtYield: ctx.noi != null && proceeds > 0 ? ctx.noi / proceeds : null,
      allInRate: rate != null && q.termYears > 0 ? rate + (q.origFeePct + q.exitFeePct) / q.termYears : null,
      allInYearlyCost: firstYearInterest + (q.termYears > 0 ? fees / q.termYears : fees),
      cashOutIn: ctx.existingLoanBalance != null ? netProceeds - ctx.existingLoanBalance : null,
      cost3y: costOver(3),
      cost5y: costOver(5),
      rank: 0,
      notes: [...new Set(notes)],
    };
  });

  // Rank: lowest all-in rate first; ties go to larger net proceeds. Quotes without a rate go last.
  const order = [...results].sort(
    (a, b) => (a.allInRate ?? Infinity) - (b.allInRate ?? Infinity) || b.netProceeds - a.netProceeds,
  );
  order.forEach((r, i) => (r.rank = i + 1));
  return { results: order, warnings };
}
