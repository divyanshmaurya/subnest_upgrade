// Hold-period cash flow and returns. Pure functions, like the rest of /shared: the model never
// does this arithmetic. The projection runs lease by lease, month by month, from the rent roll:
//
// - In-place leases pay their rent-roll rent until they expire (the rent roll lists no bumps).
// - At expiry a lease renews with probability p at market rent; otherwise the suite sits empty
//   for the downtime and is then re-let at market rent. Revenue is the probability-weighted
//   blend of the two, the usual "market leasing assumptions" approach.
// - Vacant suites are re-let at market rent after the downtime.
// - Re-let space is assumed to stay leased through the sale. Market rent steps up each year.
// - NOI = rental revenue − operating expenses (the memo's definition; expense recoveries over
//   base years are excluded, as the memo excludes them).
// - Sale at the end of the hold at next year's NOI ÷ exit cap, less selling costs.

import { annualDebtService, isLeased, numField, rentRollTotals, capRate } from './deal.js';
import { addMonths, isIsoDate, toUtcMs } from './dates.js';
import { fmtMonthYear } from './format.js';
import type { FinancingInputs, MemoExtraction, RentRollRow } from './types.js';

export interface ReturnsAssumptions {
  holdYears: number;
  /** Market rent, $/SF/yr. Null = the rent roll's average in-place rent, rounded to the dollar. */
  marketRentPsf: number | null;
  marketRentGrowth: number;
  expenseGrowth: number;
  /** Probability an expiring tenant renews, 0..1 */
  renewalProb: number;
  /** Months a suite sits empty before a new tenant starts paying. */
  downtimeMonths: number;
  /** Tenant improvements + leasing commissions, $/SF, for a new lease. */
  leasingCostNewPsf: number;
  /** Same, for a renewal. */
  leasingCostRenewalPsf: number;
  /** Null = going-in cap + 25 bps, rounded to 5 bps. */
  exitCap: number | null;
  sellingCosts: number;
  /** Target for "max price at target IRR". */
  targetLeveredIrr: number;
}

export const DEFAULT_RETURNS: ReturnsAssumptions = {
  holdYears: 5,
  marketRentPsf: null,
  marketRentGrowth: 0.03,
  expenseGrowth: 0.03,
  renewalProb: 0.65,
  downtimeMonths: 9,
  leasingCostNewPsf: 90,
  leasingCostRenewalPsf: 40,
  exitCap: null,
  sellingCosts: 0.02,
  targetLeveredIrr: 0.12,
};

export const HOLD_CHOICES = [3, 5, 7, 10] as const;

export interface ResolvedAssumptions extends Omit<ReturnsAssumptions, 'marketRentPsf' | 'exitCap'> {
  marketRentPsf: number;
  exitCap: number;
  marketRentDerived: boolean;
  exitCapDerived: boolean;
}

export function defaultMarketRent(ex: MemoExtraction): number | null {
  const avg = rentRollTotals(ex.rentRoll).avgRentPsf;
  return avg == null ? null : Math.round(avg);
}

export function defaultExitCap(goingIn: number | null): number {
  if (goingIn == null || !(goingIn > 0)) return 0.0675;
  return Math.round((goingIn + 0.0025) * 2000) / 2000;
}

export function resolveAssumptions(a: ReturnsAssumptions, ex: MemoExtraction): ResolvedAssumptions {
  const price = numField(ex.fields.askingPrice);
  const noi = numField(ex.fields.statedNoi);
  const mr = a.marketRentPsf ?? defaultMarketRent(ex) ?? 0;
  const ec = a.exitCap ?? defaultExitCap(capRate(noi, price));
  return {
    ...a,
    holdYears: Math.min(Math.max(Math.round(a.holdYears), 1), 15),
    renewalProb: clamp01(a.renewalProb),
    downtimeMonths: Math.max(0, Math.round(a.downtimeMonths)),
    marketRentPsf: mr,
    exitCap: ec,
    marketRentDerived: a.marketRentPsf == null,
    exitCapDerived: a.exitCap == null,
  };
}

const clamp01 = (n: number) => Math.min(Math.max(n, 0), 1);

// -------------------------------------------------------------- operations

export interface OperatingYear {
  year: number;
  /** "Dec 2026 – Nov 2027" */
  period: string;
  /** Rent from leases on the rent roll, before they expire. */
  inPlaceRent: number;
  /** Expected rent from renewals, re-let space and vacant suites leased up. */
  marketRent: number;
  revenue: number;
  expenses: number;
  noi: number;
  /** Expected TI + leasing commissions. */
  leasingCosts: number;
  /** NOI − leasing costs */
  cashFlow: number;
}

export interface Operations {
  asOf: string;
  assumptions: ResolvedAssumptions;
  /** holdYears + 1 years: the last one is only used to value the sale. */
  years: OperatingYear[];
  /** Leased rows with no expiry date, held at in-place rent throughout. */
  rowsWithoutExpiry: string[];
}

/** First month index (0 = as-of month) the lease no longer covers. */
export function expiryMonth(asOf: string, leaseEnd: string, limit: number): number {
  const end = toUtcMs(leaseEnd);
  for (let m = 0; m <= limit; m++) {
    if (toUtcMs(addMonths(asOf, m)) > end) return m;
  }
  return limit + 1;
}

export function projectOperations(ex: MemoExtraction, asOf: string, a: ResolvedAssumptions): Operations | { error: string } {
  const opexStated = numField(ex.fields.operatingExpenses);
  const gross = numField(ex.fields.grossRent);
  const noi = numField(ex.fields.statedNoi);
  const opex0 = opexStated ?? (gross != null && noi != null ? gross - noi : null);
  if (opex0 == null) return { error: 'The memo has no operating expenses, so NOI cannot be projected.' };
  if (!ex.rentRoll.length) return { error: 'There is no rent roll to project from.' };

  const nYears = a.holdYears + 1;
  const months = nYears * 12;
  const inPlace = new Array<number>(nYears).fill(0);
  const market = new Array<number>(nYears).fill(0);
  const costs = new Array<number>(nYears).fill(0);
  const mkt = (m: number) => a.marketRentPsf * Math.pow(1 + a.marketRentGrowth, Math.floor(m / 12));
  const rowsWithoutExpiry: string[] = [];

  const leaseUp = (r: RentRollRow, from: number, p: number) => {
    const sf = r.sf ?? 0;
    if (from < months) costs[Math.floor(from / 12)] += p * a.leasingCostRenewalPsf * sf;
    const newStart = from + a.downtimeMonths;
    if (newStart < months) costs[Math.floor(newStart / 12)] += (1 - p) * a.leasingCostNewPsf * sf;
    for (let m = Math.max(from, 0); m < months; m++) {
      const share = p + (m >= newStart ? 1 - p : 0);
      market[Math.floor(m / 12)] += (share * mkt(m) * sf) / 12;
    }
  };

  for (const r of ex.rentRoll) {
    const sf = r.sf ?? 0;
    if (sf <= 0) continue;
    if (!isLeased(r) || r.rentPsf == null) {
      leaseUp(r, 0, 0);
      continue;
    }
    if (!r.leaseEnd || !isIsoDate(r.leaseEnd)) {
      rowsWithoutExpiry.push(r.tenant);
      for (let y = 0; y < nYears; y++) inPlace[y] += sf * r.rentPsf;
      continue;
    }
    const e = Math.min(expiryMonth(asOf, r.leaseEnd, months), months);
    for (let m = 0; m < e; m++) inPlace[Math.floor(m / 12)] += (sf * r.rentPsf) / 12;
    if (e < months) leaseUp(r, e, a.renewalProb);
  }

  const years: OperatingYear[] = [];
  for (let y = 0; y < nYears; y++) {
    const revenue = inPlace[y] + market[y];
    const expenses = opex0 * Math.pow(1 + a.expenseGrowth, y);
    const yNoi = revenue - expenses;
    years.push({
      year: y + 1,
      period: `${fmtMonthYear(addMonths(asOf, y * 12))} – ${fmtMonthYear(addMonths(asOf, y * 12 + 11))}`,
      inPlaceRent: inPlace[y],
      marketRent: market[y],
      revenue,
      expenses,
      noi: yNoi,
      leasingCosts: costs[y],
      cashFlow: yNoi - costs[y],
    });
  }
  return { asOf, assumptions: a, years, rowsWithoutExpiry };
}

// ----------------------------------------------------------------- capital

/** Loan balance after `years` of monthly payments. */
export function loanBalance(loan: number, rate: number, amortYears: number, years: number): number {
  if (loan <= 0) return 0;
  if (amortYears <= 0) return loan;
  const n = Math.round(Math.min(years, amortYears) * 12);
  const r = rate / 12;
  const pmt = annualDebtService(loan, rate, amortYears) / 12;
  if (r === 0) return Math.max(0, loan - pmt * n);
  const g = Math.pow(1 + r, n);
  return Math.max(0, loan * g - (pmt * (g - 1)) / r);
}

export function npv(rate: number, flows: number[]): number {
  return flows.reduce((s, cf, t) => s + cf / Math.pow(1 + rate, t), 0);
}

/** Annual IRR by bisection. Null when the flows never change sign or no root is bracketed. */
export function irr(flows: number[]): number | null {
  if (!flows.some((f) => f < 0) || !flows.some((f) => f > 0)) return null;
  let lo = -0.99;
  let hi = 10;
  let fLo = npv(lo, flows);
  const fHi = npv(hi, flows);
  if (!Number.isFinite(fLo) || !Number.isFinite(fHi) || Math.sign(fLo) === Math.sign(fHi)) return null;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    const f = npv(mid, flows);
    if (Math.abs(f) < 1e-7 || hi - lo < 1e-10) return mid;
    if (Math.sign(f) === Math.sign(fLo)) {
      lo = mid;
      fLo = f;
    } else hi = mid;
  }
  return (lo + hi) / 2;
}

export interface CapitalYear {
  year: number;
  cashFlow: number;
  debtService: number;
  leveredCashFlow: number;
}

export interface Returns {
  price: number;
  holdYears: number;
  exitCap: number;
  exitNoi: number;
  exitValue: number;
  sellingCosts: number;
  netSale: number;
  loan: number;
  equity: number;
  debtService: number;
  loanBalanceAtExit: number;
  unleveredFlows: number[];
  leveredFlows: number[];
  unleveredIrr: number | null;
  leveredIrr: number | null;
  /** Total levered distributions ÷ equity */
  equityMultiple: number | null;
  avgCashOnCash: number | null;
  /** Sum of levered flows, equity included */
  profit: number;
  years: CapitalYear[];
}

export function capitalReturns(
  ops: Operations,
  price: number,
  fin: FinancingInputs,
  overrides: { exitCap?: number } = {},
): Returns {
  const a = ops.assumptions;
  const h = a.holdYears;
  const exitCap = overrides.exitCap ?? a.exitCap;
  const exitNoi = ops.years[h].noi;
  const exitValue = exitCap > 0 ? exitNoi / exitCap : 0;
  const sellingCosts = exitValue * a.sellingCosts;
  const netSale = exitValue - sellingCosts;

  const ltv = Math.min(Math.max(fin.ltv, 0), 0.95);
  const loan = price * ltv;
  const equity = price - loan;
  const debtService = annualDebtService(loan, fin.rate, fin.amortYears);
  const balance = loanBalance(loan, fin.rate, fin.amortYears, h);

  const years: CapitalYear[] = ops.years.slice(0, h).map((y) => ({
    year: y.year,
    cashFlow: y.cashFlow,
    debtService,
    leveredCashFlow: y.cashFlow - debtService,
  }));
  const unleveredFlows = [-price, ...years.map((y) => y.cashFlow)];
  unleveredFlows[h] += netSale;
  const leveredFlows = [-equity, ...years.map((y) => y.leveredCashFlow)];
  leveredFlows[h] += netSale - balance;

  const distributions = leveredFlows.slice(1).reduce((s, x) => s + x, 0);
  return {
    price,
    holdYears: h,
    exitCap,
    exitNoi,
    exitValue,
    sellingCosts,
    netSale,
    loan,
    equity,
    debtService,
    loanBalanceAtExit: balance,
    unleveredFlows,
    leveredFlows,
    unleveredIrr: irr(unleveredFlows),
    leveredIrr: irr(leveredFlows),
    equityMultiple: equity > 0 ? distributions / equity : null,
    avgCashOnCash: equity > 0 ? years.reduce((s, y) => s + y.leveredCashFlow, 0) / h / equity : null,
    profit: leveredFlows.reduce((s, x) => s + x, 0),
    years,
  };
}

/**
 * Highest price that still earns the target levered IRR (bisection; levered IRR falls as price
 * rises with LTV held constant). Null if even 30% of asking misses the target.
 */
export function maxPriceForIrr(ops: Operations, asking: number, fin: FinancingInputs, target: number): number | null {
  const at = (p: number) => capitalReturns(ops, p, fin).leveredIrr;
  let lo = asking * 0.3;
  let hi = asking * 2;
  const irrLo = at(lo);
  if (irrLo == null || irrLo < target) return null;
  const irrHi = at(hi);
  if (irrHi != null && irrHi >= target) return hi;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    const r = at(mid);
    if (r != null && r >= target) lo = mid;
    else hi = mid;
    if (hi - lo < 1000) break;
  }
  return Math.floor(lo / 10_000) * 10_000;
}

// ------------------------------------------------------------- sensitivity

export const PRICE_STEPS = [-0.15, -0.1, -0.05, 0, 0.05];
export const EXIT_CAP_STEPS = [-0.005, -0.0025, 0, 0.0025, 0.005];

export interface SensitivityGrid {
  prices: { delta: number; price: number }[];
  exitCaps: { delta: number; exitCap: number }[];
  /** cells[exitCapIndex][priceIndex] */
  cells: { leveredIrr: number | null; unleveredIrr: number | null; equityMultiple: number | null }[][];
}

export function returnsSensitivity(ops: Operations, asking: number, fin: FinancingInputs): SensitivityGrid {
  const base = ops.assumptions.exitCap;
  const prices = PRICE_STEPS.map((delta) => ({ delta, price: asking * (1 + delta) }));
  const exitCaps = EXIT_CAP_STEPS.map((delta) => ({ delta, exitCap: Math.max(0.0025, base + delta) }));
  const cells = exitCaps.map((ec) =>
    prices.map((p) => {
      const r = capitalReturns(ops, p.price, fin, { exitCap: ec.exitCap });
      return { leveredIrr: r.leveredIrr, unleveredIrr: r.unleveredIrr, equityMultiple: r.equityMultiple };
    }),
  );
  return { prices, exitCaps, cells };
}

// ---------------------------------------------------------------- all-in-one

export interface ReturnsAnalysis {
  ops: Operations;
  base: Returns;
  maxPrice: number | null;
  grid: SensitivityGrid;
}

export function analyzeReturns(
  ex: MemoExtraction,
  asOf: string,
  fin: FinancingInputs,
  assumptions: ReturnsAssumptions,
  priceOverride?: number,
): ReturnsAnalysis | { error: string } {
  const asking = priceOverride ?? numField(ex.fields.askingPrice);
  if (asking == null || asking <= 0) return { error: 'The memo has no asking price, so returns cannot be computed.' };
  const a = resolveAssumptions(assumptions, ex);
  if (!(a.marketRentPsf > 0)) return { error: 'Set a market rent to project re-leasing.' };
  const ops = projectOperations(ex, asOf, a);
  if ('error' in ops) return ops;
  return {
    ops,
    base: capitalReturns(ops, asking, fin),
    maxPrice: maxPriceForIrr(ops, asking, fin, a.targetLeveredIrr),
    grid: returnsSensitivity(ops, asking, fin),
  };
}
